import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  PLATFORM_AI_PROVIDERS,
  createAdminClient,
  currentPeriod,
  encryptCredentials,
  envelopeToRow,
  forgetPlatformCache,
  getPlatformAiSettings,
  getPlatformEmailSettings,
  loadMasterKey,
} from "@app/db";
import { getConnectionTester } from "@app/providers";
import { sendDbError } from "../errors.js";
import { appName } from "../appInfo.js";
import { requireLiveSession } from "../auth.js";

/**
 * The platform console's server side: settings for the whole application that
 * only a platform admin (a row in platform_admins, set in the Supabase SQL
 * editor) may read or change. Every route except the two small read-only ones
 * checks that on the server; hiding the menu is only a convenience.
 */

type EmailKey = "invite" | "welcome" | "connection_alert";

/** The wording each platform email uses until a platform admin changes it. */
const EMAIL_WORDING: Record<EmailKey, { label: string; subject: string; body: string | null; bodyLabel: string | null; placeholders: string[] }> = {
  invite: {
    label: "Team invite",
    subject: `{{inviter}} invited you to join {{org}} on ${appName()}`,
    body: `{{inviter}} has invited you to join their organization on ${appName()}.`,
    bodyLabel: "Opening line",
    placeholders: ["org", "inviter", "role"],
  },
  welcome: {
    label: "Welcome (after first sign-in)",
    subject: `Welcome to ${appName()}, {{name}}`,
    body: `Your account is ready. Sign in to ${appName()} to get started.`,
    bodyLabel: "Opening paragraph",
    placeholders: ["name"],
  },
  connection_alert: {
    label: "Connection stopped working (to organization owners)",
    subject: `${appName()}: your {{provider}} connection needs reconnecting`,
    body: `To fix it: open Organization in ${appName()}, find the connection under Connections, and connect it again (sign in to the same account, or paste a new key). You can use Test to confirm it works.`,
    bodyLabel: "How to fix it",
    placeholders: ["org", "count", "provider"],
  },
};
const EMAIL_KEYS = Object.keys(EMAIL_WORDING) as EmailKey[];

export async function requirePlatformAdmin(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  if (!(await requireLiveSession(req, reply))) return false;
  const { data, error } = await req.supabase.rpc("is_platform_admin");
  if (error) {
    sendDbError(reply, error);
    return false;
  }
  if (data !== true) {
    reply.code(403).send({ error: "forbidden", message: "The platform console is only for platform administrators." });
    return false;
  }
  return true;
}

const settingsInput = z.object({
  ai: z
    .object({
      enabled: z.boolean(),
      provider: z.enum(PLATFORM_AI_PROVIDERS),
      model: z.string().trim().max(120),
      defaultMonthlyCallsPerOrg: z.number().int().min(0).max(1_000_000),
    })
    .partial()
    .optional(),
  email: z.object({ fromName: z.string().trim().max(60) }).partial().optional(),
});

export const platformConsoleRoutes: FastifyPluginAsync = async (app) => {
  // Anyone signed in: is the platform console theirs to see?
  app.get("/platform/me", async (req, reply) => {
    const { data, error } = await req.supabase.rpc("is_platform_admin");
    if (error) return sendDbError(reply, error);
    return { isPlatformAdmin: data === true };
  });

  app.get("/platform/settings", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const db = createAdminClient() as any;
    const [ai, email, keyRow, templateRows] = await Promise.all([
      getPlatformAiSettings(db),
      getPlatformEmailSettings(db),
      db.from("platform_credentials").select("provider, updated_at").eq("key", "ai").maybeSingle(),
      db.from("platform_email_templates").select("key, subject, body, updated_at"),
    ]);
    const overrides = new Map<string, { subject: string; body: string | null }>(((templateRows.data as { key: string; subject: string; body: string | null }[] | null) ?? []).map((r) => [r.key, r]));
    return {
      ai: { ...ai, keySet: !!keyRow.data, keyProvider: (keyRow.data as { provider?: string } | null)?.provider ?? null },
      email: { ...email, fromAddress: process.env.PLATFORM_EMAIL_FROM ?? null, deliveryConfigured: !!(process.env.PLATFORM_RESEND_API_KEY && process.env.PLATFORM_EMAIL_FROM) },
      templates: EMAIL_KEYS.map((key) => ({ key, ...EMAIL_WORDING[key], override: overrides.get(key) ?? null })),
    };
  });

  app.put("/platform/settings", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const input = settingsInput.parse(req.body);
    const db = createAdminClient() as any;
    const save = async (key: string, current: object, patch: object | undefined) => {
      if (!patch || !Object.keys(patch).length) return null;
      const { error } = await db.from("platform_settings").upsert({ key, value: { ...current, ...patch }, updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: "key" });
      return error ?? null;
    };
    const errors = [
      await save("ai", await getPlatformAiSettings(db), input.ai),
      await save("email", await getPlatformEmailSettings(db), input.email),
    ].filter(Boolean);
    if (errors.length) return sendDbError(reply, errors[0] as never);
    forgetPlatformCache();
    return { ok: true };
  });

  // The platform's own AI key: tested before it's saved, stored encrypted, never returned.
  app.put("/platform/ai-key", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const input = z.object({ provider: z.enum(PLATFORM_AI_PROVIDERS), apiKey: z.string().trim().min(1).max(500) }).parse(req.body);
    const tester = getConnectionTester(input.provider);
    const result = tester ? await tester({ apiKey: input.apiKey }) : { ok: false, error: "No way to test this provider" };
    if (!result.ok) return reply.code(400).send({ error: "key_rejected", message: `That key didn't work: ${result.error ?? "the provider rejected it"}` });
    const envelope = encryptCredentials(JSON.stringify({ apiKey: input.apiKey }), loadMasterKey(process.env.CREDENTIAL_VAULT_MASTER_KEY));
    const db = createAdminClient() as any;
    const { error } = await db
      .from("platform_credentials")
      .upsert({ key: "ai", provider: input.provider, ...envelopeToRow(envelope), updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  app.delete("/platform/ai-key", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const { error } = await (createAdminClient() as any).from("platform_credentials").delete().eq("key", "ai");
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  app.put("/platform/email-templates/:key", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const { key } = z.object({ key: z.enum(["invite", "welcome", "connection_alert"]) }).parse(req.params);
    const input = z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().max(2000).nullish() }).parse(req.body);
    const { error } = await (createAdminClient() as any)
      .from("platform_email_templates")
      .upsert({ key, subject: input.subject, body: input.body || null, updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  // Back to the built-in wording.
  app.delete("/platform/email-templates/:key", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const { key } = z.object({ key: z.enum(["invite", "welcome", "connection_alert"]) }).parse(req.params);
    const { error } = await (createAdminClient() as any).from("platform_email_templates").delete().eq("key", key);
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  // Each organization's use of the platform's AI key this month, and its allowance.
  app.get("/platform/usage", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const db = createAdminClient() as any;
    const [ai, orgs, usage, limits] = await Promise.all([
      getPlatformAiSettings(db),
      db.from("organizations").select("id, name").order("name").limit(1000),
      db.from("platform_ai_usage").select("org_id, calls").eq("period", currentPeriod()),
      db.from("platform_org_limits").select("org_id, ai_monthly_calls"),
    ]);
    const used = new Map<string, number>(((usage.data as { org_id: string; calls: number }[] | null) ?? []).map((r) => [r.org_id, r.calls]));
    const own = new Map<string, number | null>(((limits.data as { org_id: string; ai_monthly_calls: number | null }[] | null) ?? []).map((r) => [r.org_id, r.ai_monthly_calls]));
    const rows = ((orgs.data as { id: string; name: string }[] | null) ?? []).map((o) => {
      const override = own.get(o.id);
      return { orgId: o.id, name: o.name, used: used.get(o.id) ?? 0, limit: typeof override === "number" ? override : ai.defaultMonthlyCallsPerOrg, hasOverride: typeof override === "number" };
    });
    rows.sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
    return { period: currentPeriod(), defaultLimit: ai.defaultMonthlyCallsPerOrg, organizations: rows };
  });

  // A different monthly allowance for one organization; null goes back to the default.
  app.put("/platform/orgs/:orgId/limits", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const { orgId } = z.object({ orgId: z.string().uuid() }).parse(req.params);
    const input = z.object({ aiMonthlyCalls: z.number().int().min(0).max(1_000_000).nullable() }).parse(req.body);
    const db = createAdminClient() as any;
    const { error } =
      input.aiMonthlyCalls === null
        ? await db.from("platform_org_limits").delete().eq("org_id", orgId)
        : await db.from("platform_org_limits").upsert({ org_id: orgId, ai_monthly_calls: input.aiMonthlyCalls, updated_at: new Date().toISOString() }, { onConflict: "org_id" });
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });
};
