import { createAdminClient, decryptCredentials, loadMasterKey, rowToEnvelope } from "@app/db";
import { getConnectionTester, isTransientFailure } from "@app/providers";
import type { Logger } from "pino";

function masterKey() {
  return loadMasterKey(process.env.CREDENTIAL_VAULT_MASTER_KEY);
}

export const HEALTH_CHECK_EVERY_MS = 60 * 60 * 1000;
/** Consecutive failed checks before a connection is declared broken (~3 hours). */
export const FAILURES_BEFORE_BROKEN = 3;
const MAX_CHECKS_PER_TICK = 25;
/** Checked a few at a time, so a slow provider can't make the tick outlast the 5-minute scheduler. */
const CHECK_CONCURRENCY = 5;
const CHECK_TIMEOUT_MS = 15_000;

/**
 * Hourly check that integrations (the LLM keys) still work, so a key that
 * was revoked (or a token that expired) is found and the owner told, rather
 * than every send quietly failing until someone clicks Test. It runs the same
 * credential check as the Test button.
 *
 * Declaring a connection broken pauses its sends, so this is careful:
 *   - a temporary problem (network, timeout, rate limit, provider outage)
 *     counts as "don't know" and changes nothing;
 *   - a real credential failure must repeat on FAILURES_BEFORE_BROKEN checks
 *     in a row before the connection is marked broken;
 */
export type HealthOutcome = "ok" | "failed" | "unknown";

export function outcomeOf(result: { ok: boolean; error?: string }): HealthOutcome {
  if (result.ok) return "ok";
  return isTransientFailure(result.error) ? "unknown" : "failed";
}

export function nextHealth(failures: number, outcome: HealthOutcome): { failures: number; broken: boolean } {
  if (outcome === "ok") return { failures: 0, broken: false };
  if (outcome === "unknown") return { failures, broken: false };
  const n = failures + 1;
  return n >= FAILURES_BEFORE_BROKEN ? { failures: 0, broken: true } : { failures: n, broken: false };
}

export function isHealthCheckDue(lastCheckedAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastCheckedAt) return true;
  return now - new Date(lastCheckedAt).getTime() >= HEALTH_CHECK_EVERY_MS;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms / 1000}s`)), ms))]);
}

export async function runConnectionHealthTick(log: Logger): Promise<void> {
  const db = createAdminClient();
  const { data, error } = await db
    .from("provider_connections")
    .select("id, kind, provider, health_failures, last_health_check_at, encrypted_credentials, encryption_iv, encryption_tag, encrypted_dek, dek_iv, dek_tag")
    .eq("status", "connected")
    .in("kind", ["ai"])
    .order("last_health_check_at", { ascending: true, nullsFirst: true })
    .limit(MAX_CHECKS_PER_TICK * 2);
  if (error) {
    log.error({ error }, "connection health: failed to list connections");
    return;
  }

  const due = ((data as any[]) ?? []).filter((c) => isHealthCheckDue(c.last_health_check_at)).slice(0, MAX_CHECKS_PER_TICK);
  for (let i = 0; i < due.length; i += CHECK_CONCURRENCY) {
    await Promise.all(due.slice(i, i + CHECK_CONCURRENCY).map((conn) => checkOneConnection(db, conn, log)));
  }
}

async function checkOneConnection(db: ReturnType<typeof createAdminClient>, conn: any, log: Logger): Promise<void> {
  const now = new Date().toISOString();
  try {
    const tester = getConnectionTester(conn.provider);
    if (!tester) {
      await db.from("provider_connections").update({ last_health_check_at: now }).eq("id", conn.id);
      return;
    }
    const credentials = JSON.parse(decryptCredentials(rowToEnvelope(conn), masterKey())) as Record<string, string>;

    let outcome: HealthOutcome;
    let detail = "";
    try {
      const result = await withTimeout(tester(credentials), CHECK_TIMEOUT_MS);
      outcome = outcomeOf(result);
      detail = result.error ?? "";
    } catch (err) {
      // The check itself threw (network, timeout): not evidence the credentials are bad.
      const message = err instanceof Error ? err.message : String(err);
      outcome = isTransientFailure(message) ? "unknown" : "failed";
      detail = message;
    }

    const next = nextHealth(conn.health_failures ?? 0, outcome);
    if (next.broken) {
      await db
        .from("provider_connections")
        .update({
          status: "needs_reconnect",
          needs_reconnect_reason: `Stopped working: ${detail || "the provider rejected the saved credentials"} (found by the hourly check, ${FAILURES_BEFORE_BROKEN} times in a row)`,
          health_failures: 0,
          last_health_check_at: now,
        })
        .eq("id", conn.id);
      log.warn({ connId: conn.id, provider: conn.provider, detail }, "connection health: marked needs_reconnect");
    } else {
      await db.from("provider_connections").update({ health_failures: next.failures, last_health_check_at: now }).eq("id", conn.id);
      if (outcome === "failed") log.warn({ connId: conn.id, provider: conn.provider, detail, failures: next.failures }, "connection health: check failed");
    }
  } catch (err) {
    // Our own problem (decrypt, database): leave the connection alone.
    log.error({ err, connId: conn.id }, "connection health: check errored");
  }
}
