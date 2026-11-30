import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { featureMap, isOrgFeatureKey, ORG_FEATURES } from "@app/core";
import { createAdminClient, encryptCredentials, envelopeToRow, forgetPlatformCache, getEasebuzzCredentials, getPlatformPaymentSettings, listPlans, loadMasterKey, sendingBlock, type OrgBilling } from "@app/db";
import { sendDbError } from "../errors.js";
import { requirePlatformAdmin } from "./platformConsole.js";

/**
 * Plans, payments and customers' balances, for the platform console. Only a
 * platform admin passes the check on every route. A plan's price and size can
 * be changed at any time; that only affects purchases made afterwards.
 */

const planFields = {
  name: z.string().trim().min(1).max(40),
  priceInr: z.number().int().min(0).max(10_000_000),
  messageLimit: z.number().int().min(0).max(100_000_000),
  durationDays: z.number().int().min(1).max(3660),
};

export const platformBillingRoutes: FastifyPluginAsync = async (app) => {
  app.get("/platform/billing", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const db = createAdminClient() as any;
    const [plans, pay, creds, orgs, billing, orders, features] = await Promise.all([
      listPlans(db, { includeInactive: true }),
      getPlatformPaymentSettings(db),
      getEasebuzzCredentials(db, process.env.CREDENTIAL_VAULT_MASTER_KEY),
      db.from("organizations").select("id, name").order("name").limit(1000),
      db.from("org_billing").select("*").limit(1000),
      db.from("payment_orders").select("txnid, org_id, plan_id, status, amount_inr, created_at, paid_at").order("created_at", { ascending: false }).limit(25),
      db.from("org_features").select("org_id, flags"),
    ]);
    const flagsByOrg = new Map(((features.data as { org_id: string; flags: Record<string, unknown> }[] | null) ?? []).map((f) => [f.org_id, f.flags]));
    const byOrg = new Map(((billing.data as OrgBilling[] | null) ?? []).map((b) => [b.org_id, b]));
    const planName = new Map(plans.map((p) => [p.id, p.name]));
    const trialIds = new Set(plans.filter((p) => p.is_trial).map((p) => p.id));
    const orgName = new Map(((orgs.data as { id: string; name: string }[] | null) ?? []).map((o) => [o.id, o.name]));
    return {
      featureDefs: ORG_FEATURES,
      plans: plans.map((p) => ({ id: p.id, key: p.key, name: p.name, isTrial: p.is_trial, priceInr: p.price_inr, messageLimit: p.message_limit, durationDays: p.duration_days, active: p.active })),
      payments: { gateway: "easebuzz", enabled: pay.enabled, env: pay.env, keySet: !!creds, ready: pay.enabled && !!creds, returnUrl: `${(process.env.API_PUBLIC_URL ?? "").replace(/\/+$/, "")}/billing/easebuzz/return`, webhookUrl: `${(process.env.API_PUBLIC_URL ?? "").replace(/\/+$/, "")}/billing/easebuzz/webhook` },
      customers: ((orgs.data as { id: string; name: string }[] | null) ?? []).map((o) => {
        const b = byOrg.get(o.id);
        return {
          orgId: o.id,
          name: o.name,
          planName: b?.plan_id ? (planName.get(b.plan_id) ?? "Plan") : "None",
          planIsTrial: b?.plan_id ? (trialIds.has(b.plan_id)) : false,
          balance: b?.balance ?? 0,
          sentInPeriod: b?.sent_in_period ?? 0,
          periodEnd: b?.period_end ?? null,
          unlimited: b?.unlimited ?? false,
          held: b?.held ?? false,
          block: b ? sendingBlock(b) : null,
          features: featureMap(flagsByOrg.get(o.id)),
        };
      }),
      orders: ((orders.data as { txnid: string; org_id: string; plan_id: string; status: string; amount_inr: number; created_at: string; paid_at: string | null }[] | null) ?? []).map((o) => ({
        txnid: o.txnid,
        orgName: orgName.get(o.org_id) ?? "Organization",
        planName: planName.get(o.plan_id) ?? "Plan",
        status: o.status,
        amountInr: Number(o.amount_inr),
        createdAt: o.created_at,
        paidAt: o.paid_at,
      })),
    };
  });

  app.post("/platform/plans", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const input = z.object({ key: z.string().regex(/^[a-z0-9][a-z0-9_-]{1,29}$/, "Use lowercase letters, numbers, - or _"), ...planFields, priceInr: planFields.priceInr.min(1) }).parse(req.body);
    const db = createAdminClient() as any;
    const { data: last } = await db.from("billing_plans").select("sort").order("sort", { ascending: false }).limit(1);
    const sort = ((last as { sort: number }[] | null)?.[0]?.sort ?? 0) + 1;
    const { error } = await db.from("billing_plans").insert({ key: input.key, name: input.name, price_inr: input.priceInr, message_limit: input.messageLimit, duration_days: input.durationDays, sort });
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  app.put("/platform/plans/:id", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const input = z.object({ ...planFields, active: z.boolean() }).partial().parse(req.body);
    const db = createAdminClient() as any;
    const { data: existing } = await db.from("billing_plans").select("is_trial").eq("id", id).maybeSingle();
    if (!existing) return reply.code(404).send({ error: "not_found", message: "Plan not found." });
    const isTrial = (existing as { is_trial: boolean }).is_trial;
    // The Trial is free and always on: new organizations start on it.
    if (isTrial && (input.active === false || (input.priceInr ?? 0) > 0)) {
      return reply.code(400).send({ error: "invalid_plan", message: "The Trial is always free and can't be turned off." });
    }
    if (!isTrial && input.priceInr !== undefined && input.priceInr < 1) return reply.code(400).send({ error: "invalid_plan", message: "A paid plan needs a price of at least 1." });
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.priceInr !== undefined) patch.price_inr = input.priceInr;
    if (input.messageLimit !== undefined) patch.message_limit = input.messageLimit;
    if (input.durationDays !== undefined) patch.duration_days = input.durationDays;
    if (input.active !== undefined) patch.active = input.active;
    const { error } = await db.from("billing_plans").update(patch).eq("id", id);
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  app.put("/platform/payments", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const input = z.object({ enabled: z.boolean(), env: z.enum(["test", "prod"]) }).partial().parse(req.body);
    const db = createAdminClient() as any;
    const current = await getPlatformPaymentSettings(db);
    const next = { ...current, ...input };
    if (next.enabled && !(await getEasebuzzCredentials(db, process.env.CREDENTIAL_VAULT_MASTER_KEY))) {
      return reply.code(400).send({ error: "key_missing", message: "Save the Easebuzz merchant key and salt before turning online payment on." });
    }
    const { error } = await db.from("platform_settings").upsert({ key: "payments", value: next, updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  // The merchant key and salt: stored encrypted, never returned.
  app.put("/platform/payments-key", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const input = z.object({ merchantKey: z.string().trim().min(4).max(200), salt: z.string().trim().min(4).max(200) }).parse(req.body);
    const envelope = encryptCredentials(JSON.stringify({ merchantKey: input.merchantKey, salt: input.salt }), loadMasterKey(process.env.CREDENTIAL_VAULT_MASTER_KEY));
    const db = createAdminClient() as any;
    const { error } = await db
      .from("platform_credentials")
      .upsert({ key: "easebuzz", provider: "easebuzz", ...envelopeToRow(envelope), updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  app.delete("/platform/payments-key", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const db = createAdminClient() as any;
    const { error } = await db.from("platform_credentials").delete().eq("key", "easebuzz");
    if (error) return sendDbError(reply, error);
    // Without a key, online payment can't work: switch it off too.
    const current = await getPlatformPaymentSettings(db);
    await db.from("platform_settings").upsert({ key: "payments", value: { ...current, enabled: false }, updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: "key" });
    forgetPlatformCache();
    return { ok: true };
  });

  // Optional features, per customer (see ORG_FEATURES in @app/core): switched on one at a time by a platform administrator.
  app.put("/platform/orgs/:orgId/features", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const { orgId } = z.object({ orgId: z.string().uuid() }).parse(req.params);
    const input = z.object({ feature: z.string().refine(isOrgFeatureKey, "Unknown feature."), enabled: z.boolean() }).parse(req.body);
    const db = createAdminClient() as any;
    const { data: current } = await db.from("org_features").select("flags").eq("org_id", orgId).maybeSingle();
    const flags = { ...((current as { flags?: Record<string, unknown> } | null)?.flags ?? {}), [input.feature]: input.enabled };
    const { error } = await db.from("org_features").upsert({ org_id: orgId, flags, updated_by: req.userId, updated_at: new Date().toISOString() }, { onConflict: "org_id" });
    // 23503: no such organization.
    if (error?.code === "23503") return reply.code(404).send({ error: "not_found", message: "Organization not found." });
    if (error) return sendDbError(reply, error);
    forgetPlatformCache();
    return { ok: true };
  });

  // Change one customer's plan or allowance by hand: give a plan, add credits, extend, or lift the limit.
  app.put("/platform/orgs/:orgId/billing", async (req, reply) => {
    if (!(await requirePlatformAdmin(req, reply))) return reply;
    const { orgId } = z.object({ orgId: z.string().uuid() }).parse(req.params);
    const input = z
      .object({
        planId: z.string().uuid().optional(),
        addMessages: z.number().int().min(-1_000_000).max(100_000_000).optional(),
        extendDays: z.number().int().min(-3660).max(3660).optional(),
        unlimited: z.boolean().optional(),
      })
      .parse(req.body);
    const db = createAdminClient() as any;
    if (input.planId) {
      const { error } = await db.rpc("grant_plan", { p_org: orgId, p_plan: input.planId });
      if (error) return sendDbError(reply, error);
    }
    if (input.addMessages !== undefined || input.extendDays !== undefined || input.unlimited !== undefined) {
      const { error } = await db.rpc("adjust_org_billing", { p_org: orgId, p_add_messages: input.addMessages ?? 0, p_extend_days: input.extendDays ?? 0, p_unlimited: input.unlimited ?? null });
      if (error) return sendDbError(reply, error);
    }
    forgetPlatformCache();
    return { ok: true };
  });
};
