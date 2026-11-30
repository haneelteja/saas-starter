import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { featureMap } from "@app/core";
import { createAdminClient, getEasebuzzCredentials, getPlatformPaymentSettings, listPlans, resumeOrgSends, sendingBlock, type BillingPlan, type OrgBilling } from "@app/db";
import { EasebuzzError, formatAmount, initiatePayment, newTxnId, safeFirstName, safeProductInfo, verifyResponse } from "../easebuzz.js";
import { sendDbError } from "../errors.js";
import { appName } from "../appInfo.js";
import { requireLiveSession } from "../auth.js";

/**
 * A customer's plan: what they have left, the plans on offer, paying for one
 * (Easebuzz hosted checkout), and resuming after it was put on hold.
 * Plans, prices and the payment keys are set by the platform admin in the
 * platform console; nothing here trusts the browser about prices.
 */

async function requireOrgAdmin(req: FastifyRequest, reply: FastifyReply, orgId: string): Promise<boolean> {
  const { data, error } = await req.supabase.rpc("can_admin_org", { p_org_id: orgId });
  if (error) {
    sendDbError(reply, error);
    return false;
  }
  if (data !== true) {
    reply.code(403).send({ error: "forbidden", message: "Only an owner or admin of this organization can change its plan." });
    return false;
  }
  return true;
}

const planOut = (p: BillingPlan) => ({ id: p.id, key: p.key, name: p.name, isTrial: p.is_trial, priceInr: p.price_inr, messageLimit: p.message_limit, durationDays: p.duration_days });

function webBase(): string {
  return (process.env.WEB_PUBLIC_URL || (process.env.CORS_ORIGINS ?? "").split(",")[0] || "").trim().replace(/\/+$/, "");
}

const checkoutInput = z.object({
  planId: z.string().uuid(),
  // Easebuzz needs a contact number for the payer.
  phone: z.string().trim().regex(/^(\+\d{1,4}[- ]?)?\d{5,15}$/, "Enter a valid phone number"),
});

export const billingRoutes: FastifyPluginAsync = async (app) => {
  app.get("/orgs/:orgId/billing", async (req, reply) => {
    const { orgId } = z.object({ orgId: z.string().uuid() }).parse(req.params);
    // Read as the signed-in person: only members of the organization can see its row.
    const { data: row, error } = await req.supabase.from("org_billing").select("*").eq("org_id", orgId).maybeSingle();
    if (error) return sendDbError(reply, error);
    const billing = row as OrgBilling | null;
    if (!billing) return reply.code(404).send({ error: "not_found", message: "No plan information for this organization." });

    const admin = createAdminClient() as any;
    const { data: isAdminData } = await req.supabase.rpc("can_admin_org", { p_org_id: orgId });
    const canManage = isAdminData === true;
    const [plans, pay, creds] = await Promise.all([listPlans(admin), getPlatformPaymentSettings(admin), getEasebuzzCredentials(admin, process.env.CREDENTIAL_VAULT_MASTER_KEY)]);
    const current = plans.find((p) => p.id === billing.plan_id) ?? (billing.plan_id ? (await listPlans(admin, { includeInactive: true })).find((p) => p.id === billing.plan_id) : undefined);

    let orders: unknown[] = [];
    if (canManage) {
      const { data } = await admin.from("payment_orders").select("txnid, status, amount_inr, created_at, paid_at, plan_id").eq("org_id", orgId).order("created_at", { ascending: false }).limit(5);
      const names = new Map((await listPlans(admin, { includeInactive: true })).map((p) => [p.id, p.name]));
      orders = ((data as { txnid: string; status: string; amount_inr: number; created_at: string; paid_at: string | null; plan_id: string }[] | null) ?? []).map((o) => ({
        txnid: o.txnid,
        status: o.status,
        amountInr: Number(o.amount_inr),
        planName: names.get(o.plan_id) ?? "Plan",
        createdAt: o.created_at,
        paidAt: o.paid_at,
      }));
    }

    return {
      plan: current ? planOut(current) : null,
      balance: billing.balance,
      sentInPeriod: billing.sent_in_period,
      periodStart: billing.period_start,
      periodEnd: billing.period_end,
      unlimited: billing.unlimited,
      held: billing.held,
      // Why nothing is running, if nothing is: held, expired or exhausted.
      block: sendingBlock(billing),
      canManage,
      paymentsAvailable: pay.enabled && !!creds,
      plans: plans.filter((p) => !p.is_trial).map(planOut),
      orders,
    };
  });

  // Which optional features the platform has switched on for this organization (so the app can hide what is off).
  app.get("/orgs/:orgId/features", async (req) => {
    const { orgId } = z.object({ orgId: z.string().uuid() }).parse(req.params);
    // Read as the signed-in person: someone outside the organization sees nothing, so everything reads as off.
    const { data } = await req.supabase.from("org_features").select("flags").eq("org_id", orgId).maybeSingle();
    return featureMap((data as { flags?: Record<string, unknown> } | null)?.flags);
  });

  // Start paying for a plan: records the order at the plan's current price, then sends the customer to Easebuzz.
  app.post("/orgs/:orgId/billing/checkout", async (req, reply) => {
    const { orgId } = z.object({ orgId: z.string().uuid() }).parse(req.params);
    const input = checkoutInput.parse(req.body);
    if (!(await requireLiveSession(req, reply))) return reply; // taking a payment: a signed-out session must not count
    if (!(await requireOrgAdmin(req, reply, orgId))) return reply;

    const admin = createAdminClient() as any;
    const [pay, creds] = await Promise.all([getPlatformPaymentSettings(admin), getEasebuzzCredentials(admin, process.env.CREDENTIAL_VAULT_MASTER_KEY)]);
    const apiUrl = (process.env.API_PUBLIC_URL ?? "").replace(/\/+$/, "");
    if (!pay.enabled || !creds || !apiUrl) {
      return reply.code(503).send({ error: "payments_unavailable", message: "Online payment isn't available yet. Please contact support to change your plan." });
    }
    const plan = (await listPlans(admin)).find((p) => p.id === input.planId);
    if (!plan || plan.is_trial || plan.price_inr < 1) return reply.code(400).send({ error: "invalid_plan", message: "That plan can't be bought." });
    if (!req.userEmail) return reply.code(400).send({ error: "no_email", message: "Your account has no email address to send the receipt to." });

    const txnid = newTxnId(randomUUID());
    const { error: insertErr } = await admin.from("payment_orders").insert({ txnid, org_id: orgId, plan_id: plan.id, amount_inr: plan.price_inr, message_limit: plan.message_limit, duration_days: plan.duration_days, created_by: req.userId });
    if (insertErr) return sendDbError(reply, insertErr);

    try {
      const url = await initiatePayment(creds.merchantKey, creds.salt, pay.env, {
        txnid,
        amount: formatAmount(plan.price_inr),
        productinfo: safeProductInfo(`${appName()} ${plan.name} plan`),
        firstname: safeFirstName(req.userEmail.split("@")[0] ?? ""),
        email: req.userEmail,
        phone: input.phone,
        surl: `${apiUrl}/billing/easebuzz/return`,
        furl: `${apiUrl}/billing/easebuzz/return`,
      });
      return { url, txnid };
    } catch (err) {
      await admin.from("payment_orders").update({ status: "failed" }).eq("txnid", txnid).eq("status", "created");
      // The gateway's own reason goes to the log, not to the customer.
      req.log.error({ err, txnid }, "could not start the Easebuzz payment");
      const message = err instanceof EasebuzzError && /reach/.test(err.message) ? err.message : "We couldn't start the payment. Please try again, or contact support.";
      return reply.code(502).send({ error: "payment_start_failed", message });
    }
  });

  // Lifts the hold, once there is something to send with, and nudges the scheduler so held work goes out now.
  app.post("/orgs/:orgId/billing/resume", async (req, reply) => {
    const { orgId } = z.object({ orgId: z.string().uuid() }).parse(req.params);
    if (!(await requireOrgAdmin(req, reply, orgId))) return reply;
    const admin = createAdminClient() as any;
    const result = await resumeOrgSends(admin, orgId);
    if (result !== "ok") {
      return reply.code(409).send({
        error: "plan_limit",
        reason: result,
        message: result === "expired" ? "Your plan period has ended. Renew or upgrade your plan first." : "There are no credits left. Upgrade your plan first.",
      });
    }
    // If your features queue work that waits while usage is on hold, start it here (for example enqueue a job per project).
    return { resumed: true };
  });
};

/**
 * Easebuzz posts here (the customer's browser, on return from the payment page, and Easebuzz's own server
 * notification). A result counts only when its hash checks out against the saved salt, and money is applied by
 * one database function that handles a repeat safely and compares the amount with what was ordered.
 */
export type PaymentOutcome = "paid" | "already" | "failed" | "pending" | "invalid" | "unavailable";

const FAILED = new Set(["failure", "failed", "usercancelled", "dropped", "bounced"]);

export async function handleEasebuzzResult(body: Record<string, string | undefined>, log: { warn: (o: unknown, m: string) => void }): Promise<PaymentOutcome> {
  const admin = createAdminClient() as any;
  const creds = await getEasebuzzCredentials(admin, process.env.CREDENTIAL_VAULT_MASTER_KEY);
  if (!creds) return "unavailable";
  if (!verifyResponse(creds.merchantKey, creds.salt, body)) {
    log.warn({ txnid: body.txnid }, "payment result rejected: signature did not match");
    return "invalid";
  }
  const txnid = body.txnid ?? "";
  const status = (body.status ?? "").toLowerCase();
  if (status === "success") {
    const amount = Number(body.amount);
    if (!txnid || !Number.isFinite(amount)) return "invalid";
    const { data, error } = await admin.rpc("complete_payment_order", { p_txnid: txnid, p_amount: amount, p_gateway_ref: body.easepayid ?? null });
    if (error) throw error;
    if (data === "paid") return "paid";
    if (data === "already") return "already";
    log.warn({ txnid, result: data }, "a signed payment did not match an order");
    return "invalid";
  }
  if (FAILED.has(status) && txnid) {
    await admin.from("payment_orders").update({ status: "failed", gateway_ref: body.easepayid ?? null }).eq("txnid", txnid).eq("status", "created");
    return "failed";
  }
  return "pending";
}

export const billingPublicRoutes: FastifyPluginAsync = async (app) => {
  const asBody = (b: unknown) => (b && typeof b === "object" ? (b as Record<string, string | undefined>) : {});

  // The customer's browser comes back here after the payment page.
  app.post("/billing/easebuzz/return", async (req, reply) => {
    let outcome: PaymentOutcome = "pending";
    try {
      outcome = await handleEasebuzzResult(asBody(req.body), req.log);
    } catch (err) {
      req.log.error({ err }, "couldn't record a payment result");
    }
    const shown = outcome === "paid" || outcome === "already" ? "success" : outcome === "failed" ? "failed" : "check";
    return reply.redirect(`${webBase()}/billing?payment=${shown}`, 303);
  });
  // Opening the address directly (no signed result) just lands on the billing page.
  app.get("/billing/easebuzz/return", async (_req, reply) => reply.redirect(`${webBase()}/billing`, 303));

  // Easebuzz's own server-to-server notification: the same check, answered with plain JSON.
  app.post("/billing/easebuzz/webhook", async (req, reply) => {
    try {
      const outcome = await handleEasebuzzResult(asBody(req.body), req.log);
      // No keys to check it with: ask Easebuzz to send it again rather than letting a real payment go unrecorded.
      if (outcome === "unavailable") return reply.code(503).send({ ok: false });
      return reply.code(outcome === "invalid" ? 400 : 200).send({ ok: outcome !== "invalid" });
    } catch (err) {
      req.log.error({ err }, "couldn't record a payment notification");
      return reply.code(500).send({ ok: false });
    }
  });
};
