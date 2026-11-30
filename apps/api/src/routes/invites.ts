import type { FastifyPluginAsync } from "fastify";
import { enforceActorLimits } from "../userRateLimit.js";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@app/db";
import { sendDbError } from "../errors.js";
import { sendInviteEmail } from "../platformEmail.js";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const INVITABLE_ROLES = ["admin", "viewer", "project_viewer"] as const;
const createInviteInput = z.object({
  email: z.string().email(),
  role: z.enum(INVITABLE_ROLES),
  // Only meaningful for project_viewer — applied to project_client_access
  // once the invite is accepted (see /invites/accept below) so the member
  // isn't scoped to zero projects the moment they join.
  projectIds: z.array(z.string().uuid()).optional(),
});

/** Authenticated routes — registered inside the /v1 group, same as everything else. */
export const inviteRoutes: FastifyPluginAsync = async (app) => {
  app.post("/orgs/:orgId/invites", async (req, reply) => {
    const { orgId } = req.params as { orgId: string };
    const body = createInviteInput.parse(req.body);
    // Every invite sends an e-mail from the platform's own domain.
    const allowed = await enforceActorLimits(req, reply, [
      { action: "invite", actor: `user:${req.userId}`, max: 20, windowSeconds: 3600 },
      { action: "invite", actor: `org:${orgId}`, max: 50, windowSeconds: 86400 },
    ]);
    if (!allowed) return reply;

    const { data: org, error: orgErr } = await req.supabase.from("organizations").select("name").eq("id", orgId).maybeSingle();
    if (orgErr) return sendDbError(reply, orgErr);
    if (!org) return reply.code(404).send({ error: "not_found" });

    const projectIds = body.role === "project_viewer" ? Array.from(new Set(body.projectIds ?? [])) : [];
    if (projectIds.length) {
      const { data: owned, error: ownedErr } = await req.supabase.from("projects").select("id").eq("org_id", orgId).in("id", projectIds);
      if (ownedErr) return sendDbError(reply, ownedErr);
      if ((owned?.length ?? 0) !== projectIds.length) {
        return reply.code(400).send({ error: "validation_error", message: "One or more projects don't belong to this organization." });
      }
    }

    const token = randomBytes(24).toString("base64url");
    // Insert through the caller's own RLS context (can_admin_org-gated) —
    // a non-admin gets a 403 here, same as any other admin-only write.
    const { data: invite, error } = await req.supabase
      .from("invites")
      .insert({
        org_id: orgId,
        email: body.email,
        role: body.role,
        invited_by: req.userId,
        token_hash: hashToken(token),
        project_ids: body.role === "project_viewer" ? projectIds : null,
      })
      .select()
      .single();
    if (error) return sendDbError(reply, error);

    const webUrl = process.env.WEB_PUBLIC_URL ?? "";
    try {
      await sendInviteEmail({
        to: body.email,
        orgName: (org as any).name,
        inviterEmail: req.userEmail,
        role: body.role,
        acceptUrl: `${webUrl}/accept-invite?token=${token}`,
      });
    } catch (err) {
      // The invite row is already saved — a resend (re-calling this with the
      // same email) is always possible, so a delivery failure here shouldn't
      // look like the whole operation failed, just that email didn't go out.
      req.log.error({ err }, "failed to send invite email");
      return reply.code(502).send({ error: "email_failed", message: err instanceof Error ? err.message : "Couldn't send the invite email." });
    }
    return reply.code(201).send(invite);
  });

  app.get("/orgs/:orgId/invites", async (req, reply) => {
    const { orgId } = req.params as { orgId: string };
    const { data, error } = await req.supabase
      .from("invites")
      .select("id, org_id, email, role, status, expires_at, created_at")
      .eq("org_id", orgId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) return sendDbError(reply, error);
    return data;
  });

  app.post("/orgs/:orgId/invites/:inviteId/revoke", async (req, reply) => {
    const { orgId, inviteId } = req.params as { orgId: string; inviteId: string };
    const { data, error } = await req.supabase
      .from("invites")
      .update({ status: "revoked" })
      .eq("id", inviteId)
      .eq("org_id", orgId)
      .select()
      .maybeSingle();
    if (error) return sendDbError(reply, error);
    if (!data) return reply.code(404).send({ error: "not_found" });
    return data;
  });

  // The invitee has no org access yet, so can_admin_org can't gate this —
  // the admin client verifies the token/expiry/email match by hand instead,
  // then performs the one membership insert RLS would otherwise block.
  app.post("/invites/accept", async (req, reply) => {
    const { token } = z.object({ token: z.string().min(1) }).parse(req.body);
    const db = createAdminClient();
    const { data: invite, error } = await db.from("invites").select("*").eq("token_hash", hashToken(token)).maybeSingle();
    if (error) return sendDbError(reply, error);
    if (!invite) return reply.code(404).send({ error: "not_found", message: "This invite link isn't valid." });
    const inv = invite as any;
    if (inv.status === "revoked") return reply.code(410).send({ error: "revoked", message: "This invite was revoked." });
    if (inv.status === "accepted") return reply.code(410).send({ error: "already_accepted", message: "This invite was already accepted." });
    if (new Date(inv.expires_at).getTime() < Date.now()) return reply.code(410).send({ error: "expired", message: "This invite has expired." });
    if (inv.email.toLowerCase() !== req.userEmail.toLowerCase()) {
      return reply.code(403).send({ error: "email_mismatch", message: `This invite was sent to ${inv.email} — sign in with that address to accept it.` });
    }

    const { data: existing } = await db.from("memberships").select("id, role").eq("org_id", inv.org_id).eq("user_id", req.userId).maybeSingle();
    let membershipId = (existing as { id: string } | null)?.id ?? null;
    // An existing admin/viewer already sees every project in the org: adding
    // project_client_access rows would do nothing for them (and must not
    // narrow anything), so project scoping only applies to project viewers.
    const effectiveRole = (existing as { role?: string } | null)?.role ?? inv.role;
    if (!membershipId) {
      const { data: created, error: memErr } = await db
        .from("memberships")
        .insert({ org_id: inv.org_id, user_id: req.userId, role: inv.role })
        .select("id")
        .single();
      if (memErr) return sendDbError(reply, memErr);
      membershipId = (created as { id: string }).id;
    }

    // Carries over the projects picked at invite time (see POST
    // /orgs/:orgId/invites above) so a project_viewer isn't scoped to zero
    // projects the moment they accept.
    if (inv.role === "project_viewer" && effectiveRole === "project_viewer" && Array.isArray(inv.project_ids) && inv.project_ids.length) {
      // Only projects that actually belong to the invite's org (service-role
      // write, so re-checked here as well as by the 0057 invite policy).
      const { data: ownProjects } = await db.from("projects").select("id").eq("org_id", inv.org_id).in("id", inv.project_ids as string[]);
      const rows = ((ownProjects as { id: string }[]) ?? []).map((p) => ({ membership_id: membershipId, project_id: p.id }));
      if (rows.length) {
        // Upsert-ignore: an already-member re-accepting (or a second invite
        // for the same project) must not fail on the primary key.
        const { error: pcaErr } = await db.from("project_client_access").upsert(rows, { onConflict: "membership_id,project_id", ignoreDuplicates: true });
        if (pcaErr) return sendDbError(reply, pcaErr);
      }
    }

    // Conditional on still being pending, so two racing accepts can't both win.
    await db.from("invites").update({ status: "accepted", accepted_at: new Date().toISOString() }).eq("id", inv.id).eq("status", "pending");
    return { orgId: inv.org_id };
  });
};

/** Public preview — no auth, the token itself is the secret. Lets the
 * accept-invite page show "you're invited to X as Y" before/while the
 * visitor signs in, same reasoning as intake.ts's token-gated public routes. */
export const publicInviteRoutes: FastifyPluginAsync = async (app) => {
  app.get("/invites/preview", async (req, reply) => {
    const { token } = req.query as { token?: string };
    if (!token) return reply.code(400).send({ error: "validation_error", message: "token is required" });
    const db = createAdminClient();
    const { data: invite } = await db.from("invites").select("org_id, email, role, status, expires_at").eq("token_hash", hashToken(token)).maybeSingle();
    if (!invite) return reply.code(404).send({ error: "not_found" });
    const inv = invite as any;
    const { data: org } = await db.from("organizations").select("name").eq("id", inv.org_id).maybeSingle();
    const valid = inv.status === "pending" && new Date(inv.expires_at).getTime() >= Date.now();
    return { orgName: (org as any)?.name ?? "", email: inv.email, role: inv.role, valid, status: inv.status };
  });
};
