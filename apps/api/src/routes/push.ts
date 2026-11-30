import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prefsFromRow } from "@app/core";
import { createAdminClient } from "@app/db";
import { isAllowedPushEndpoint, sendWebPush, webPushConfigured, webPushPublicKey } from "@app/providers";
import { sendDbError } from "../errors.js";
import { appName } from "../appInfo.js";
import { enforceActorLimits } from "../userRateLimit.js";

/** Most devices one person can have alerts on (a phone, a laptop, a few browsers). */
const MAX_DEVICES_PER_USER = 10;

const subscribeBody = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(6).max(100) }),
});
const unsubscribeBody = z.object({ endpoint: z.string().url().max(2000) });
const preferencesBody = z.object({
  updates: z.boolean(),
  attention: z.boolean(),
  hideDetails: z.boolean(),
  mutedProjectIds: z.array(z.string().uuid()).max(200),
});

/**
 * Alerts on a phone or desktop (Web Push). The browser asks for permission and hands over a subscription; the
 * worker sends alerts (usage problems today: apps/worker/src/pushBilling.ts; add your own next to it). Nothing here is
 * tied to a project: a person gets alerts for every project they can see.
 */
export const pushRoutes: FastifyPluginAsync = async (app) => {
  // The public half of the key pair, which the browser needs to subscribe. Not a secret.
  app.get("/push/config", async () => ({ enabled: webPushConfigured(), publicKey: webPushPublicKey() }));

  app.get("/push/subscriptions", async (req, reply) => {
    const { data, error } = await req.supabase.from("push_subscriptions").select("endpoint, created_at, last_sent_at, user_agent").eq("user_id", req.userId);
    if (error) return sendDbError(reply, error);
    return data ?? [];
  });

  app.post("/push/subscriptions", async (req, reply) => {
    if (!webPushConfigured()) return reply.code(503).send({ error: "push_not_configured", message: "Phone alerts are not set up on this server yet." });
    if (!(await enforceActorLimits(req, reply, [{ action: "push_subscribe", actor: `user:${req.userId}`, max: 30, windowSeconds: 3600 }]))) return reply;
    const { endpoint, keys } = subscribeBody.parse(req.body);
    if (!isAllowedPushEndpoint(endpoint)) return reply.code(400).send({ error: "validation_error", message: "That device's push address is not supported." });

    // Written with the service role: a device that is passed to someone else moves to whoever signs in on it now.
    const db = createAdminClient();
    const { data: mine, error: countErr } = await db.from("push_subscriptions").select("endpoint").eq("user_id", req.userId);
    if (countErr) return sendDbError(reply, countErr);
    const known = (mine ?? []).some((r: { endpoint: string }) => r.endpoint === endpoint);
    if (!known && (mine?.length ?? 0) >= MAX_DEVICES_PER_USER) {
      return reply.code(400).send({ error: "validation_error", message: `Alerts are on for ${MAX_DEVICES_PER_USER} devices already. Turn one off first.` });
    }
    const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"].slice(0, 300) : null;
    const { error } = await db
      .from("push_subscriptions")
      .upsert({ user_id: req.userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, user_agent: userAgent }, { onConflict: "endpoint" });
    if (error) return sendDbError(reply, error);
    return reply.code(201).send({ ok: true });
  });

  app.delete("/push/subscriptions", async (req, reply) => {
    const { endpoint } = unsubscribeBody.parse(req.body);
    const { error } = await createAdminClient().from("push_subscriptions").delete().eq("user_id", req.userId).eq("endpoint", endpoint);
    if (error) return sendDbError(reply, error);
    return { ok: true };
  });

  // What this person wants alerts for (shared by all their devices). Defaults until they choose.
  app.get("/push/preferences", async (req, reply) => {
    const { data, error } = await req.supabase.from("push_preferences").select("updates, attention, hide_details, muted_project_ids").eq("user_id", req.userId).maybeSingle();
    if (error) return sendDbError(reply, error);
    return prefsFromRow(data as Parameters<typeof prefsFromRow>[0]);
  });

  app.put("/push/preferences", async (req, reply) => {
    const body = preferencesBody.parse(req.body);
    // Only projects this person can see can be muted (an unknown id would just sit in the list).
    let mutedProjectIds = [...new Set(body.mutedProjectIds)];
    if (mutedProjectIds.length) {
      const { data: visible, error: visErr } = await req.supabase.from("projects").select("id").in("id", mutedProjectIds);
      if (visErr) return sendDbError(reply, visErr);
      const ok = new Set(((visible ?? []) as { id: string }[]).map((p) => p.id));
      mutedProjectIds = mutedProjectIds.filter((id) => ok.has(id));
    }
    const { error } = await createAdminClient()
      .from("push_preferences")
      .upsert(
        { user_id: req.userId, updates: body.updates, attention: body.attention, hide_details: body.hideDetails, muted_project_ids: mutedProjectIds, updated_at: new Date().toISOString() },
        { onConflict: "user_id" }
      );
    if (error) return sendDbError(reply, error);
    return { updates: body.updates, attention: body.attention, hideDetails: body.hideDetails, mutedProjectIds };
  });

  // Sends a test alert to the caller's own devices, so they can see it work.
  app.post("/push/test", async (req, reply) => {
    if (!webPushConfigured()) return reply.code(503).send({ error: "push_not_configured", message: "Phone alerts are not set up on this server yet." });
    if (!(await enforceActorLimits(req, reply, [{ action: "push_test", actor: `user:${req.userId}`, max: 10, windowSeconds: 3600 }]))) return reply;
    const db = createAdminClient();
    const { data, error } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", req.userId);
    if (error) return sendDbError(reply, error);
    const subs = (data ?? []) as { id: string; endpoint: string; p256dh: string; auth: string }[];
    if (!subs.length) return reply.code(400).send({ error: "validation_error", message: "Turn on alerts on this device first." });
    let sent = 0;
    for (const s of subs) {
      const res = await sendWebPush(s, { title: `${appName()} alerts are on`, body: "You will see alerts here.", url: "/dashboard", tag: "app-test" });
      if (res.ok) sent++;
      else if (res.gone) await db.from("push_subscriptions").delete().eq("id", s.id);
      else req.log.warn({ status: res.status, message: res.message }, "test alert failed");
    }
    if (!sent) return reply.code(502).send({ error: "push_failed", message: "The alert could not be delivered. Turn alerts off and on again on this device." });
    return { ok: true, sent };
  });
};
