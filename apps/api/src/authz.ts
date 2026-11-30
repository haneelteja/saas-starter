import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Explicit write-permission gate for routes whose *effect* happens through the
 * service-role client (sending a real message, enqueueing a sync, emailing a
 * report). RLS on the caller's own reads only proves they can SEE the project
 * — a viewer passes every read policy — so any route that then acts with
 * createAdminClient() must ask the database directly whether this caller may
 * write. can_write_project() is the same SECURITY DEFINER function every
 * write policy uses (owner/admin of the project's org), so this can never
 * drift from what RLS itself would allow.
 *
 * Fails closed: an RPC error is treated the same as "no".
 */
export async function canWriteProject(req: FastifyRequest, projectId: string): Promise<boolean> {
  const { data, error } = await req.supabase.rpc("can_write_project", { p_project_id: projectId });
  return !error && data === true;
}

/**
 * Sends a 403 `{ error: "forbidden" }` and returns false when the caller may
 * not write to this project. Usage:
 *
 *   if (!(await requireProjectWrite(req, reply, projectId))) return reply;
 */
export async function requireProjectWrite(req: FastifyRequest, reply: FastifyReply, projectId: string): Promise<boolean> {
  if (await canWriteProject(req, projectId)) return true;
  reply.code(403).send({
    error: "forbidden",
    message: "You don't have write access to this project.",
    timestamp: new Date().toISOString(),
    requestId: req.id,
  });
  return false;
}
