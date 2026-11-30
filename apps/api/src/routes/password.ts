import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { passwordError } from "@app/core";
import { createAdminClient } from "@app/db";
import { requireLiveSession } from "../auth.js";
import { enforceActorLimits } from "../userRateLimit.js";
import { hashPassword, matchesHash, PASSWORD_HISTORY_SIZE } from "../passwordHistory.js";

const REUSED = "You've used this password before. Choose one you haven't used recently.";

/**
 * Setting a password (after signing in, or from the emailed reset link). It goes through here, not straight to
 * Supabase, so the same rules apply every time: the strength rules, and no repeating the password in use or one
 * of the last few, and signs the account out everywhere else. Only salted hashes are remembered. A person can only ever change their own password: the
 * account comes from the signed-in session, never from the request.
 */
export const passwordRoutes: FastifyPluginAsync = async (app) => {
  app.post("/me/password", async (req, reply) => {
    const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
    if (!req.userId || !req.userEmail) return reply.code(401).send({ error: "unauthorized", message: "Please sign in again." });
    if (!(await requireLiveSession(req, reply))) return reply;
    if (!(await enforceActorLimits(req, reply, [{ action: "set_password", actor: `user:${req.userId}`, max: 10, windowSeconds: 3600 }]))) return reply;

    const rule = passwordError(password);
    if (rule) return reply.code(400).send({ error: "weak_password", message: rule });

    const admin = createAdminClient() as any;

    // The password in use now (older ones may not be remembered): compared by the database against the stored hash.
    // If that can't be answered, nothing is changed: a failed check must never read as "not the same".
    const { data: sameAsCurrent, error: matchErr } = await admin.rpc("current_password_matches", { p_user: req.userId, p_password: password });
    if (matchErr) {
      req.log.error({ err: matchErr }, "couldn't compare the new password with the current one");
      return reply.code(503).send({ error: "check_unavailable", message: "Couldn't check your password just now. Please try again." });
    }
    if (sameAsCurrent === true) return reply.code(409).send({ error: "password_reused", message: REUSED });
    const { data: history } = await admin.from("password_history").select("id, hash").eq("user_id", req.userId).order("created_at", { ascending: false }).limit(PASSWORD_HISTORY_SIZE);
    for (const row of (history as { id: string; hash: string }[] | null) ?? []) {
      if (await matchesHash(password, row.hash)) return reply.code(409).send({ error: "password_reused", message: REUSED });
    }

    const { error } = await admin.auth.admin.updateUserById(req.userId, { password, user_metadata: { has_password: true } });
    if (error) return reply.code(400).send({ error: "password_rejected", message: error.message });

    // A changed password should end every other sign-in of this account (someone who got in with the old one is
    // out), keeping the one making this change.
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
    if (token) {
      try {
        await admin.auth.admin.signOut(token, "others");
      } catch (err) {
        req.log.warn({ err }, "couldn't sign out the account's other sessions after a password change");
      }
    }

    // Remember it, and forget the ones older than the window.
    const { error: saveErr } = await admin.from("password_history").insert({ user_id: req.userId, hash: await hashPassword(password) });
    if (saveErr) req.log.warn({ err: saveErr }, "couldn't record the new password in the history");
    const { data: all } = await admin.from("password_history").select("id").eq("user_id", req.userId).order("created_at", { ascending: false });
    const stale = ((all as { id: string }[] | null) ?? []).slice(PASSWORD_HISTORY_SIZE).map((r) => r.id);
    if (stale.length) await admin.from("password_history").delete().in("id", stale);

    return { ok: true };
  });
};
