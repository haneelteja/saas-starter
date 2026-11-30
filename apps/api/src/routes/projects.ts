import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { createAdminClient } from "@app/db";
import { sendDbError } from "../errors.js";

/**
 * A "project" is a workspace inside an organization (a brand, a team, a product line). It is the unit your own
 * features hang off: add `project_id` to your tables and the same access rules (owner/admin write, viewers read,
 * client viewers only what they were shared) apply to them. Keep this file small; project-specific settings belong
 * in your own tables.
 */
const projectInput = z.object({
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(120).optional(),
  website: z.string().trim().max(300).optional(),
  accent: z.string().trim().max(20).optional(),
});

async function isPlatformAdmin(req: FastifyRequest): Promise<boolean> {
  const { data, error } = await req.supabase.rpc("is_platform_admin");
  return !error && data === true;
}

export const projectRoutes: FastifyPluginAsync = async (app) => {
  // Who the caller is, for UI decisions such as showing the platform console. Informational only: every write is still checked.
  app.get("/me", async (req) => ({ id: req.userId, email: req.userEmail, isPlatformAdmin: await isPlatformAdmin(req) }));

  // Every project the caller can see (row-level security decides which).
  app.get("/projects", async (req, reply) => {
    const { data, error } = await req.supabase.from("projects").select("*").order("created_at");
    if (error) return sendDbError(reply, error);
    return data;
  });

  app.get("/projects/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const { data, error } = await req.supabase.from("projects").select("*").eq("id", id).maybeSingle();
    if (error) return sendDbError(reply, error);
    if (!data) return reply.code(404).send({ error: "not_found" });
    return data;
  });

  app.post("/orgs/:orgId/projects", async (req, reply) => {
    const { orgId } = req.params as { orgId: string };
    const body = projectInput.parse(req.body);
    // Only an owner or admin may add a project, checked as the caller. The insert then runs with the service role:
    // through row-level security, insert ... returning is refused because the select policy cannot see the new row yet.
    const { data: isAdmin, error: authErr } = await req.supabase.rpc("can_admin_org", { p_org_id: orgId });
    if (authErr) return sendDbError(reply, authErr);
    if (isAdmin !== true) return reply.code(403).send({ error: "forbidden", message: "Only an owner or admin of this organization can add projects." });
    const { data, error } = await createAdminClient()
      .from("projects")
      .insert({ org_id: orgId, name: body.name, brand: body.brand ?? null, website: body.website ?? null, accent: body.accent ?? null })
      .select()
      .single();
    if (error) return sendDbError(reply, error);
    return reply.code(201).send(data);
  });

  app.patch("/projects/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = projectInput.partial().parse(req.body);
    const update: Record<string, unknown> = {};
    if (body.name !== undefined) update.name = body.name;
    if (body.brand !== undefined) update.brand = body.brand || null;
    if (body.website !== undefined) update.website = body.website || null;
    if (body.accent !== undefined) update.accent = body.accent || null;
    // Row-level security only lets an owner or admin of the project's organization through.
    const { data, error } = await req.supabase.from("projects").update(update).eq("id", id).select().maybeSingle();
    if (error) return sendDbError(reply, error);
    if (!data) return reply.code(404).send({ error: "not_found" });
    return data;
  });
};
