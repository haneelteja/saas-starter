import { prefsFromRow, wantsAlert } from "@app/core";
import { createAdminClient, selectAll, sendingBlock, type SendingBlock } from "@app/db";
import { sendWebPush, webPushConfigured, type PushPayload } from "@app/providers";
import type { Logger } from "pino";
import { getRedisConnection } from "./redis.js";

/** What the alert says for each reason usage stopped. It opens the dashboard's "Needs your attention" list. */
export function billingAlert(reason: SendingBlock, orgId: string): PushPayload {
  const base = { url: `/dashboard?org=${orgId}#attention`, tag: `sending-stopped-${orgId}` };
  if (reason === "held") return { title: "Usage is on hold", body: "Nothing runs until it resumes. Tap to see what needs attention.", ...base };
  if (reason === "expired") return { title: "Your plan has ended", body: "Usage has stopped. Tap to see what needs attention.", ...base };
  return { title: "You've used all your credits", body: "Usage has stopped. Tap to see what needs attention.", ...base };
}

/**
 * Whether to announce, given what was last remembered for an organization (nothing, "ok", or the reason it was
 * stopped) and what is true now. Nothing remembered means it has been fine until now. It announces when sending has
 * just stopped or the reason changed, stays quiet while the same problem continues, and announces again after
 * usage was fine in between.
 */
export function billingTransition(previous: string | null, now: SendingBlock | null): { announce: SendingBlock | null; remember: string } {
  if (!now) return { announce: null, remember: "ok" };
  return { announce: previous === now ? null : now, remember: now };
}

/** Set once the organizations that were already stopped have been recorded, so they are not announced after a deploy. */
export const SEEDED_KEY = "push:billing:seeded";

/** Roles that can fix a billing problem, so they are the ones told. */
const BILLING_ROLES = ["owner", "admin"];
/** Organizations currently remembered as stopped, so one that has recovered can be reset without scanning them all. */
export const STOPPED_SET_KEY = "push:billing:stopped";
const stateKey = (orgId: string) => `push:billing:${orgId}`;

interface BillingRow {
  org_id: string;
  balance: number;
  period_end: string;
  unlimited: boolean;
  held: boolean;
}

/** Tells one organization's owners and admins that usage stopped. Throws if a lookup fails (nothing is claimed then). */
async function announce(db: ReturnType<typeof createAdminClient>, redis: ReturnType<typeof getRedisConnection>, row: BillingRow, reason: SendingBlock, log: Logger): Promise<void> {
  const { data: members, error: mErr } = await db.from("memberships").select("user_id, role").eq("org_id", row.org_id).in("role", BILLING_ROLES);
  if (mErr) throw mErr;
  const userIds = [...new Set(((members ?? []) as { user_id: string }[]).map((m) => m.user_id))];
  if (userIds.length) {
    const [{ data: subs, error: sErr }, { data: prefRows, error: pErr }] = await Promise.all([
      db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").in("user_id", userIds),
      db.from("push_preferences").select("user_id, updates, attention, hide_details, muted_project_ids").in("user_id", userIds),
    ]);
    if (sErr) throw sErr;
    // Choices are optional: if they cannot be read, everyone gets the defaults.
    if (pErr) log.warn({ message: pErr.message, orgId: row.org_id }, "push preferences unreadable; using the defaults");
    // Claim it only now that every lookup worked, and atomically, so two workers cannot both announce it.
    const before = await redis.getset(stateKey(row.org_id), reason);
    await redis.sadd(STOPPED_SET_KEY, row.org_id);
    if (before === reason) return;

    const prefs = new Map(((prefRows ?? []) as { user_id: string }[]).map((r) => [r.user_id, prefsFromRow(r as Parameters<typeof prefsFromRow>[0])]));
    for (const s of (subs ?? []) as { id: string; user_id: string; endpoint: string; p256dh: string; auth: string }[]) {
      if (!wantsAlert(prefs.get(s.user_id) ?? prefsFromRow(null), "attention", "")) continue;
      const res = await sendWebPush(s, billingAlert(reason, row.org_id));
      if (res.ok) await db.from("push_subscriptions").update({ last_sent_at: new Date().toISOString() }).eq("id", s.id);
      else if (res.gone) await db.from("push_subscriptions").delete().eq("id", s.id);
      else log.warn({ status: res.status, message: res.message, orgId: row.org_id }, "billing alert failed");
    }
    return;
  }
  // Nobody to tell: still remember it, so the state is tracked and a recovery is noticed.
  await redis.set(stateKey(row.org_id), reason);
  await redis.sadd(STOPPED_SET_KEY, row.org_id);
}

/**
 * Looks at the organizations whose usage is stopped (or was) each tick and tells owners and admins when sending
 * has just stopped. Only organizations with a problem are read, so this stays cheap with many customers. One
 * organization failing does not stop the others.
 */
export async function runBillingAlertTick(log: Logger): Promise<void> {
  if (!webPushConfigured()) return;
  const redis = getRedisConnection();
  const db = createAdminClient();
  const nowIso = new Date().toISOString();
  const stopped = await selectAll<BillingRow>((from, to) =>
    db
      .from("org_billing")
      .select("org_id, balance, period_end, unlimited, held")
      .or(`held.eq.true,and(unlimited.eq.false,or(balance.lte.0,period_end.lte.${nowIso}))`)
      .order("org_id")
      .range(from, to)
  );
  const stoppedNow = new Map<string, { row: BillingRow; reason: SendingBlock }>();
  for (const row of stopped) {
    const reason = sendingBlock(row);
    if (reason) stoppedNow.set(row.org_id, { row, reason });
  }

  // The first look (a new deploy, or Redis emptied) only records who is already stopped: they are not news.
  if (!(await redis.get(SEEDED_KEY))) {
    for (const { row, reason } of stoppedNow.values()) {
      await redis.set(stateKey(row.org_id), reason);
      await redis.sadd(STOPPED_SET_KEY, row.org_id);
    }
    await redis.set(SEEDED_KEY, "1");
    return;
  }

  for (const { row, reason } of stoppedNow.values()) {
    try {
      const { announce: toAnnounce, remember } = billingTransition(await redis.get(stateKey(row.org_id)), reason);
      if (!toAnnounce) {
        await redis.set(stateKey(row.org_id), remember);
        await redis.sadd(STOPPED_SET_KEY, row.org_id);
        continue;
      }
      await announce(db, redis, row, toAnnounce, log);
    } catch (err) {
      log.error({ err, orgId: row.org_id }, "billing alert failed for an organization; it will be tried again next tick");
    }
  }

  // Organizations that were stopped and are not any more: remember them as fine, so the next stop is announced.
  for (const orgId of await redis.smembers(STOPPED_SET_KEY)) {
    if (stoppedNow.has(orgId)) continue;
    await redis.set(stateKey(orgId), "ok");
    await redis.srem(STOPPED_SET_KEY, orgId);
  }
}
