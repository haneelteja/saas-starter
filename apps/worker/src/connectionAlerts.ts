import { createAdminClient, getEmailOverride } from "@app/db";
import type { Logger } from "pino";
import { buildConnectionAlertEmail, type BrokenConnection } from "./connectionAlertEmail.js";
import { sendPlatformEmail } from "./platformEmail.js";

/** An alert older than this is dropped unsent: the moment has passed and the Organization page shows the state. */
const ALERT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ALERTS_PER_TICK = 100;

export interface PendingAlert {
  id: string;
  org_id: string;
  connection_id: string;
}

export interface ConnectionState {
  id: string;
  status: string;
  kind: string;
  provider: string;
  account_label: string | null;
  needs_reconnect_reason: string | null;
}

/**
 * Which alerts still deserve an email: the connection must still exist and
 * still need a reconnect. One that was fixed (or deleted) between the
 * trigger and now would only be noise.
 */
export function partitionAlerts(
  alerts: PendingAlert[],
  connections: Map<string, ConnectionState>
): { live: { alert: PendingAlert; connection: ConnectionState }[]; recovered: PendingAlert[] } {
  const live: { alert: PendingAlert; connection: ConnectionState }[] = [];
  const recovered: PendingAlert[] = [];
  for (const alert of alerts) {
    const connection = connections.get(alert.connection_id);
    if (connection && connection.status === "needs_reconnect") live.push({ alert, connection });
    else recovered.push(alert);
  }
  return { live, recovered };
}

/** Log "platform email isn't set up" once an hour, not on every 5-minute tick. */
let lastUnconfiguredWarnAt = 0;
function platformEmailConfigured(log: Logger): boolean {
  if (process.env.PLATFORM_RESEND_API_KEY && process.env.PLATFORM_EMAIL_FROM) return true;
  if (Date.now() - lastUnconfiguredWarnAt > 60 * 60 * 1000) {
    lastUnconfiguredWarnAt = Date.now();
    log.warn("connection alerts: PLATFORM_RESEND_API_KEY / PLATFORM_EMAIL_FROM aren't set on the worker, so owners can't be emailed about broken connections");
  }
  return false;
}

function openOrganizationUrl(): string | null {
  const base = (process.env.WEB_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  return base ? `${base}/organization` : null;
}

/**
 * Emails each organization's owner(s) about connections that stopped working
 * (rows written by the trigger in migration 0077). One email per
 * organization per tick, listing everything that broke. If the platform
 * email isn't configured or sending fails, the alerts stay pending and are
 * retried on the next tick (up to a week).
 */
export async function runConnectionAlertTick(log: Logger): Promise<void> {
  // Nothing can be sent without it; leave the alerts waiting (they're kept for a week).
  if (!platformEmailConfigured(log)) return;
  const db = createAdminClient();
  const since = new Date(Date.now() - ALERT_MAX_AGE_MS).toISOString();
  const { data, error } = await db
    .from("connection_alerts")
    .select("id, org_id, connection_id")
    .is("notified_at", null)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(MAX_ALERTS_PER_TICK);
  if (error) {
    // Most likely migration 0077 hasn't been run yet.
    log.warn({ error }, "connection alerts: couldn't read pending alerts");
    return;
  }
  const alerts = (data as PendingAlert[] | null) ?? [];
  if (!alerts.length) return;

  const byOrg = new Map<string, PendingAlert[]>();
  for (const a of alerts) byOrg.set(a.org_id, [...(byOrg.get(a.org_id) ?? []), a]);

  const mark = async (ids: string[], skippedReason?: string) => {
    if (!ids.length) return;
    await db
      .from("connection_alerts")
      .update({ notified_at: new Date().toISOString(), ...(skippedReason ? { skipped_reason: skippedReason } : {}) })
      .in("id", ids);
  };

  for (const [orgId, orgAlerts] of byOrg) {
    try {
      const { data: conns } = await db
        .from("provider_connections")
        .select("id, status, kind, provider, account_label, needs_reconnect_reason")
        .in("id", [...new Set(orgAlerts.map((a) => a.connection_id))]);
      const byId = new Map(((conns as ConnectionState[] | null) ?? []).map((c) => [c.id, c]));
      const { live, recovered } = partitionAlerts(orgAlerts, byId);
      await mark(recovered.map((a) => a.id), "recovered");
      if (!live.length) continue;

      const { data: owners } = await db.from("memberships").select("user_id").eq("org_id", orgId).eq("role", "owner");
      const emails = new Set<string>();
      for (const o of (owners as { user_id: string }[] | null) ?? []) {
        const { data: u } = await db.auth.admin.getUserById(o.user_id);
        const email = u?.user?.email?.trim();
        if (email) emails.add(email);
      }
      if (!emails.size) {
        log.warn({ orgId }, "connection alerts: the organization has no owner email to notify");
        await mark(live.map((l) => l.alert.id), "no_recipient");
        continue;
      }

      const { data: org } = await db.from("organizations").select("name").eq("id", orgId).maybeSingle();
      const broken: BrokenConnection[] = live.map(({ connection }) => ({
        kind: connection.kind,
        provider: connection.provider,
        accountLabel: connection.account_label,
        reason: connection.needs_reconnect_reason,
      }));
      const wording = await getEmailOverride(db as never, "connection_alert").catch(() => null);
      const mail = buildConnectionAlertEmail({ orgName: (org as { name?: string } | null)?.name ?? "your organization", connections: broken, openUrl: openOrganizationUrl(), wording });

      let sent = 0;
      for (const to of emails) {
        try {
          await sendPlatformEmail({ to, ...mail });
          sent++;
        } catch (err) {
          log.warn({ err: err instanceof Error ? err.message : String(err), orgId }, "connection alerts: couldn't send; will retry");
        }
      }
      if (sent > 0) {
        await mark(live.map((l) => l.alert.id));
        log.info({ orgId, connections: live.length, recipients: sent }, "connection alerts: owner(s) notified");
      }
    } catch (err) {
      log.error({ err, orgId }, "connection alerts: failed for organization");
    }
  }
}
