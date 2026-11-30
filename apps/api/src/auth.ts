import type { FastifyRequest, FastifyReply } from "fastify";
import { createAnonClient, createAdminClient } from "@app/db";

declare module "fastify" {
  interface FastifyRequest {
    supabase: ReturnType<typeof createAnonClient>;
    userId: string;
    userEmail: string;
  }
}

/**
 * Validates the caller's Supabase access token and attaches a request-scoped
 * Supabase client (same token) so every query downstream runs under RLS as
 * that user — RLS (packages/db/supabase/migrations/0002_rls.sql) is the
 * authoritative permission check; routes only add clearer error messages.
 *
 * Registered with `api.addHook(...)` directly (not `api.register(...)`) because
 * Fastify encapsulates plugins registered via `.register()` — a hook added
 * inside one would never reach its sibling route plugins.
 */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!token) {
    return reply.code(401).send({ error: "missing_token" });
  }
  // The token's signature and expiry are checked here, in this process, when the project signs tokens with
  // asymmetric keys (the public keys are fetched once and cached). That saves a round trip to Supabase Auth on every
  // request. For the older shared-secret signing the library asks Supabase Auth instead, exactly as before, so this
  // works with either. What a local check can't see is a session revoked since the token was issued; it stays
  // valid until it expires (an hour by default), so actions that must not wait for that use requireLiveSession.
  const admin = createAdminClient();
  const { data, error } = await admin.auth.getClaims(token);
  const claims = data?.claims;
  if (error || !claims?.sub || claims.role !== "authenticated") {
    return reply.code(401).send({ error: "invalid_token" });
  }
  req.supabase = createAnonClient(token);
  req.userId = claims.sub;
  req.userEmail = typeof claims.email === "string" ? claims.email : "";
}

/**
 * For actions where a revoked or signed-out session must stop working at once (changing a password, taking
 * a payment, platform settings): asks Supabase Auth whether this token's session is still alive. Sends the 401 and
 * returns false when it isn't.
 */
export async function requireLiveSession(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  const { data, error } = token ? await createAdminClient().auth.getUser(token) : { data: null, error: new Error("no token") };
  if (error || !data?.user || data.user.id !== req.userId) {
    reply.code(401).send({ error: "invalid_token", message: "Please sign in again." });
    return false;
  }
  return true;
}
