import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";

const h = vi.hoisted(() => ({
  admin: null as unknown as SupabaseMock,
  user: null as unknown as SupabaseMock,
  isAdmin: true,
  billing: null as Record<string, unknown> | null,
  payments: { enabled: true, env: "test" } as Record<string, unknown>,
  credsRow: null as Record<string, unknown> | null,
  resume: "ok" as string,
  complete: "paid" as string,
  started: [] as Record<string, unknown>[],
  startFails: false,
  features: null as Record<string, unknown> | null,
}));

vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
vi.mock("../schedulerQueue.js", () => ({ getSchedulerQueue: () => ({ add: async () => undefined }) }));
vi.mock("../platformEmail.js", () => ({ sendPlatformEmail: async () => undefined }));
vi.mock("../easebuzz.js", async (orig) => ({
  ...(await orig<typeof import("../easebuzz.js")>()),
  initiatePayment: async (_k: string, _s: string, _env: string, r: Record<string, unknown>) => {
    h.started.push(r);
    if (h.startFails) throw new Error("gateway said: merchant not active");
    return "https://testpay.easebuzz.in/pay/abc";
  },
}));
const { buildApp } = await import("../app.js");
const { encryptCredentials, envelopeToRow } = await import("@app/db");

const ORG = "22222222-2222-4222-8222-222222222222";
const PLAN_BASIC = "33333333-3333-4333-8333-333333333333";
const PLAN_TRIAL = "44444444-4444-4444-8444-444444444444";
const headers = { authorization: "Bearer tok" };
const MASTER = Buffer.alloc(32, 7).toString("base64");
const KEY = "MKEY1234";
const SALT = "MSALT1234";
const future = () => new Date(Date.now() + 5 * 86_400_000).toISOString();

const plans = [
  { id: PLAN_TRIAL, key: "trial", name: "Trial", is_trial: true, price_inr: 0, message_limit: 30, duration_days: 7, active: true, sort: 0 },
  { id: PLAN_BASIC, key: "basic", name: "Basic", is_trial: false, price_inr: 2500, message_limit: 1000, duration_days: 30, active: true, sort: 1 },
];

let app: FastifyInstance;
beforeEach(async () => {
  process.env.CREDENTIAL_VAULT_MASTER_KEY = MASTER;
  process.env.API_PUBLIC_URL = "https://api.example";
  process.env.WEB_PUBLIC_URL = "https://app.example";
  h.isAdmin = true;
  h.billing = { org_id: ORG, plan_id: PLAN_TRIAL, balance: 12, sent_in_period: 18, period_start: new Date().toISOString(), period_end: future(), unlimited: false, held: false, held_reason: null, held_at: null };
  h.payments = { enabled: true, env: "test" };
  h.credsRow = { provider: "easebuzz", ...envelopeToRow(encryptCredentials(JSON.stringify({ merchantKey: KEY, salt: SALT }), Buffer.from(MASTER, "base64"))) };
  h.resume = "ok";
  h.complete = "paid";
  h.started = [];
  h.startFails = false;
  h.features = null;
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "owner@acme.example" } },
    rpc: (name) => (name === "resume_org_sends" ? { data: h.resume } : name === "complete_payment_order" ? { data: h.complete } : undefined),
    query: (op: QueryOp) => {
      if (op.table === "platform_settings") return { data: { value: h.payments } };
      if (op.table === "platform_credentials") return { data: h.credsRow };
      if (op.table === "billing_plans") return { data: plans };
      if (op.table === "projects") return { data: [{ id: "p1" }] };
      if (op.table === "payment_orders" && op.op === "select") return { data: [] };
      return undefined;
    },
  });
  h.user = createSupabaseMock({
    rpc: (name) => (name === "can_admin_org" ? { data: h.isAdmin } : undefined),
    query: (op: QueryOp) => (op.table === "org_billing" ? { data: h.billing } : op.table === "org_features" ? { data: h.features } : undefined),
  });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

const get = (url: string) => app.inject({ method: "GET", url: `/v1${url}`, headers });
const post = (url: string, payload: object) => app.inject({ method: "POST", url: `/v1${url}`, headers, payload });

describe("seeing the plan", () => {
  it("shows what's left, the plan, and the plans on offer (never the free trial)", async () => {
    const res = (await get(`/orgs/${ORG}/billing`)).json();
    expect(res).toMatchObject({ balance: 12, sentInPeriod: 18, held: false, block: null, canManage: true, paymentsAvailable: true });
    expect(res.plan).toMatchObject({ key: "trial", messageLimit: 30 });
    expect(res.plans.map((p: { key: string }) => p.key)).toEqual(["basic"]);
  });

  it("says why nothing is sending: out of messages, plan period over, or on hold", async () => {
    h.billing = { ...h.billing, balance: 0 };
    expect((await get(`/orgs/${ORG}/billing`)).json().block).toBe("exhausted");
    h.billing = { ...h.billing, balance: 5, period_end: new Date(Date.now() - 1000).toISOString() };
    expect((await get(`/orgs/${ORG}/billing`)).json().block).toBe("expired");
    h.billing = { ...h.billing, period_end: future(), held: true };
    expect((await get(`/orgs/${ORG}/billing`)).json().block).toBe("held");
  });

  it("is a 404 for someone who isn't in the organization (they can't read its row)", async () => {
    h.billing = null;
    expect((await get(`/orgs/${ORG}/billing`)).statusCode).toBe(404);
  });

  it("payment is shown as unavailable until the platform has switched it on and saved keys", async () => {
    h.payments = { enabled: false, env: "test" };
    expect((await get(`/orgs/${ORG}/billing`)).json().paymentsAvailable).toBe(false);
    h.payments = { enabled: true, env: "test" };
    h.credsRow = null;
    expect((await get(`/orgs/${ORG}/billing`)).json().paymentsAvailable).toBe(false);
  });
});

describe("a customer's optional features", () => {
  it("are all off unless the platform switched them on for this organization", async () => {
    h.features = null;
    expect((await get(`/orgs/${ORG}/features`)).json()).toEqual({ betaFeatures: false });
    h.features = { flags: { betaFeatures: true } };
    expect((await get(`/orgs/${ORG}/features`)).json()).toEqual({ betaFeatures: true });
  });
});

describe("paying for a plan", () => {
  it("records the order at the plan's own price and sends the customer to the payment page", async () => {
    const res = await post(`/orgs/${ORG}/billing/checkout`, { planId: PLAN_BASIC, phone: "9876543210" });
    expect(res.statusCode).toBe(200);
    expect(res.json().url).toBe("https://testpay.easebuzz.in/pay/abc");
    const [order] = opsOn(h.admin, "payment_orders", "insert");
    expect(order.payload).toMatchObject({ org_id: ORG, plan_id: PLAN_BASIC, amount_inr: 2500, message_limit: 1000, duration_days: 30, created_by: "u1" });
    expect(h.started[0]).toMatchObject({ amount: "2500.00", email: "owner@acme.example", surl: "https://api.example/billing/easebuzz/return" });
  });

  it("only an owner or admin may pay", async () => {
    h.isAdmin = false;
    expect((await post(`/orgs/${ORG}/billing/checkout`, { planId: PLAN_BASIC, phone: "9876543210" })).statusCode).toBe(403);
    expect(opsOn(h.admin, "payment_orders", "insert")).toHaveLength(0);
  });

  it("can't buy the free trial or an unknown plan, and needs a real phone number", async () => {
    expect((await post(`/orgs/${ORG}/billing/checkout`, { planId: PLAN_TRIAL, phone: "9876543210" })).statusCode).toBe(400);
    expect((await post(`/orgs/${ORG}/billing/checkout`, { planId: "55555555-5555-4555-8555-555555555555", phone: "9876543210" })).statusCode).toBe(400);
    expect((await post(`/orgs/${ORG}/billing/checkout`, { planId: PLAN_BASIC, phone: "abc" })).statusCode).toBe(400);
    expect(opsOn(h.admin, "payment_orders", "insert")).toHaveLength(0);
  });

  it("says plainly when online payment isn't set up", async () => {
    h.payments = { enabled: false, env: "test" };
    const res = await post(`/orgs/${ORG}/billing/checkout`, { planId: PLAN_BASIC, phone: "9876543210" });
    expect(res.statusCode).toBe(503);
    expect(opsOn(h.admin, "payment_orders", "insert")).toHaveLength(0);
  });

  it("when the gateway refuses, the order is marked failed and its reason isn't shown to the customer", async () => {
    h.startFails = true;
    const res = await post(`/orgs/${ORG}/billing/checkout`, { planId: PLAN_BASIC, phone: "9876543210" });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain("merchant not active");
    expect(opsOn(h.admin, "payment_orders", "update")[0].payload).toMatchObject({ status: "failed" });
  });
});

describe("resuming sending", () => {
  it("lifts the hold once there are messages", async () => {
    expect((await post(`/orgs/${ORG}/billing/resume`, {})).json()).toEqual({ resumed: true });
  });

  it("refuses while there is nothing to send with, and says what to do", async () => {
    h.resume = "exhausted";
    const res = await post(`/orgs/${ORG}/billing/resume`, {});
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: "plan_limit", reason: "exhausted" });
  });

  it("only an owner or admin may resume", async () => {
    h.isAdmin = false;
    expect((await post(`/orgs/${ORG}/billing/resume`, {})).statusCode).toBe(403);
  });
});

describe("the payment result from Easebuzz", () => {
  const sha = (s: string) => createHash("sha512").update(s).digest("hex");
  const signed = (over: Record<string, string> = {}) => {
    const b: Record<string, string> = { status: "success", txnid: "ech1", amount: "2500.0", productinfo: "Acme Basic plan", firstname: "owner", email: "owner@acme.example", key: KEY, easepayid: "E9", ...over };
    return { ...b, hash: sha(`${SALT}|${b.status}${"|".repeat(11)}${b.email}|${b.firstname}|${b.productinfo}|${b.amount}|${b.txnid}|${b.key}`) };
  };
  const send = (url: string, body: Record<string, string>) =>
    app.inject({ method: "POST", url, payload: new URLSearchParams(body).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
  const completions = () => h.admin.rpcLog.filter((r) => r.name === "complete_payment_order");

  it("a correctly signed success adds the plan once, for the amount that came back", async () => {
    const res = await send("/billing/easebuzz/return", signed());
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("https://app.example/billing?payment=success");
    expect(completions()).toEqual([{ name: "complete_payment_order", args: { p_txnid: "ech1", p_amount: 2500, p_gateway_ref: "E9" } }]);
  });

  it("the same result arriving again (browser and server notice) is safe", async () => {
    h.complete = "already";
    const res = await send("/billing/easebuzz/webhook", signed());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it("with no keys to check a payment against, it asks Easebuzz to send it again instead of dropping it", async () => {
    h.credsRow = null;
    const res = await send("/billing/easebuzz/webhook", signed());
    expect(res.statusCode).toBe(503);
    expect(completions()).toHaveLength(0);
  });

  it("a result with a wrong signature, or a changed amount, is refused and changes nothing", async () => {
    const forged = { ...signed(), amount: "1.00" };
    expect((await send("/billing/easebuzz/webhook", forged)).statusCode).toBe(400);
    expect((await send("/billing/easebuzz/webhook", { ...signed(), hash: "0".repeat(128) })).statusCode).toBe(400);
    expect((await send("/billing/easebuzz/webhook", { status: "success", txnid: "ech1", amount: "2500.0" })).statusCode).toBe(400);
    expect(completions()).toHaveLength(0);
  });

  it("a signed result for an amount that doesn't match the order is refused", async () => {
    h.complete = "mismatch";
    const res = await send("/billing/easebuzz/webhook", signed());
    expect(res.statusCode).toBe(400);
  });

  it("a failed or cancelled payment marks the order failed and adds nothing", async () => {
    const res = await send("/billing/easebuzz/return", signed({ status: "userCancelled" }));
    expect(res.headers.location).toBe("https://app.example/billing?payment=failed");
    expect(completions()).toHaveLength(0);
    expect(opsOn(h.admin, "payment_orders", "update")[0].payload).toMatchObject({ status: "failed" });
  });

  it("opening the return address by hand just goes to the billing page", async () => {
    const res = await app.inject({ method: "GET", url: "/billing/easebuzz/return" });
    expect(res.statusCode).toBe(303);
    expect(completions()).toHaveLength(0);
  });
});
