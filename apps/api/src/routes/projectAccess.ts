import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { sendDbError } from "../errors.js";

const setAccessInput = z.object({ projectIds: z.array(z.string().uuid()) });

/**
 * Manages which projects a `project_viewer` membership can see, via
 * project_client_access — schema'd and RLS'd since migration 0001/0002, but
 * until now nothing in the app ever wrote a row into it (the only prior
 * writer was packages/db/src/verify-phase1.ts, a one-off seed script), so
 * every project_viewer invite silently ended up scoped to zero projects.
 *
 * Every write goes through the caller's own RLS (can_write_project per
 * project row) rather than an admin-client bypass, so an org admin can only
 * grant access to projects in orgs they actually administer — a project_id
 * from an org the caller doesn't write to is rejected below before it ever
 * reaches a query, rather than silently failing to insert.
 */
export const projectAccessRoutes: FastifyPluginAsync = async (app) => {
  app.get("/orgs/:orgId/members/:membershipId/projects", async (req, reply) => {
    const { orgId, membershipId } = req.params as { orgId: string; membershipId: string };
    const { data: membership, error: memErr } = await req.supabase
      .from("memberships")
      .select("id")
      .eq("id", membershipId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (memErr) return sendDbError(reply, memErr);
    if (!membership) return reply.code(404).send({ error: "not_found" });

    const { data, error } = await req.supabase.from("project_client_access").select("project_id").eq("membership_id", membershipId);
    if (error) return sendDbError(reply, error);
    return { projectIds: ((data as { project_id: string }[]) ?? []).map((r) => r.project_id) };
  });

  app.put("/orgs/:orgId/members/:membershipId/projects", async (req, reply) => {
    const { orgId, membershipId } = req.params as { orgId: string; membershipId: string };
    const body = setAccessInput.parse(req.body);
    const projectIds = Array.from(new Set(body.projectIds));

    const { data: membership, error: memErr } = await req.supabase
      .from("memberships")
      .select("id, role")
      .eq("id", membershipId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (memErr) return sendDbError(reply, memErr);
    if (!membership) return reply.code(404).send({ error: "not_found" });
    if ((membership as { role: string }).role !== "project_viewer") {
      return reply.code(400).send({ error: "validation_error", message: "Only a Project viewer member can be scoped to specific projects." });
    }

    if (projectIds.length) {
      const { data: owned, error: ownedErr } = await req.supabase.from("projects").select("id").eq("org_id", orgId).in("id", projectIds);
      if (ownedErr) return sendDbError(reply, ownedErr);
      if ((owned?.length ?? 0) !== projectIds.length) {
        return reply.code(400).send({ error: "validation_error", message: "One or more projects don't belong to this organization." });
      }
    }

    const { error: delErr } = await req.supabase.from("project_client_access").delete().eq("membership_id", membershipId);
    if (delErr) return sendDbError(reply, delErr);

    if (projectIds.length) {
      const { error: insErr } = await req.supabase
        .from("project_client_access")
        .insert(projectIds.map((projectId) => ({ membership_id: membershipId, project_id: projectId })));
      if (insErr) return sendDbError(reply, insErr);
    }

    return { projectIds };
  });
};
