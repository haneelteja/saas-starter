import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, hasFilter, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";

const h = vi.hoisted(() => ({
  admin: null as unknown as SupabaseMock,
  user: null as unknown as SupabaseMock,
  isPlatformAdmin: true,
  payments: {} as Record<string, unknown>,
  credsRow: null as Record<string, unknown> | null,
  isTrial: false,
  noSuchOrg: false,
}));

vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
vi.mock("../platformEmail.js", () => ({ sendPlatformEmail: async () => undefined }));
const { buildApp } = await import("../app.js");

const ORG = "22222222-2222-4222-8222-222222222222";
const PLAN = "33333333-3333-4333-8333-333333333333";
const headers = { authorization: "Bearer tok" };

let app: FastifyInstance;
beforeEach(async () => {
  process.env.CREDENTIAL_VAULT_MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
  h.isPlatformAdmin = true;
  h.payments = {};
  h.credsRow = null;
  h.isTrial = false;
  h.noSuchOrg = false;
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "ops@x.com" } },
    query: (op: QueryOp) => {
      if (op.table === "platform_settings") return { data: Object.keys(h.payments).length ? { value: h.payments } : null };
      if (op.table === "platform_credentials" && op.op === "select") return { data: h.credsRow };
      if (op.table === "billing_plans" && op.op === "select" && hasFilter(op, "eq", "id", PLAN)) return { data: { is_trial: h.isTrial } };
      if (op.table === "billing_plans") return { data: [{ id: PLAN, key: "basic", name: "Basic", is_trial: false, price_inr: 2500, message_limit: 1000, duration_days: 30, active: true, sort: 1 }] };
      if (op.table === "org_features" && op.op === "upsert" && h.noSuchOrg) return { error: { code: "23503", message: "violates foreign key" } };
      if (op.table === "organizations") return { data: [{ id: ORG, name: "Acme" }] };
      if (op.table === "org_billing") return { data: [{ org_id: ORG, plan_id: PLAN, balance: 40, sent_in_period: 960, period_start: "2026-11-01T00:00:00Z", period_end: "2099-01-01T00:00:00Z", unlimited: false, held: false }] };
      return undefined;
    },
  });
  h.user = createSupabaseMock({ rpc: (name) => (name === "is_platform_admin" ? { data: h.isPlatformAdmin } : undefined), query: () => undefined });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) => app.inject({ method, url: `/v1${url}`, headers, payload });

describe("plans and payments in the platform console", () => {
  it("every route refuses someone who isn't a platform admin, touching nothing", async () => {
    h.isPlatformAdmin = false;
    const results = await Promise.all([
      call("GET", "/platform/billing"),
      call("POST", "/platform/plans", { key: "gold", name: "Gold", priceInr: 9000, messageLimit: 5, durationDays: 30 }),
      call("PUT", `/platform/plans/${PLAN}`, { priceInr: 1 }),
      call("PUT", "/platform/payments", { enabled: true }),
      call("PUT", "/platform/payments-key", { merchantKey: "abcd", salt: "efgh" }),
      call("DELETE", "/platform/payments-key"),
      call("PUT", `/platform/orgs/${ORG}/billing`, { addMessages: 500 }),
      call("PUT", `/platform/orgs/${ORG}/features`, { feature: "betaFeatures", enabled: true }),
    ]);
    for (const r of results) expect(r.statusCode).toBe(403);
    expect(opsOn(h.admin, "billing_plans")).toHaveLength(0);
    expect(opsOn(h.admin, "platform_credentials")).toHaveLength(0);
    expect(h.admin.rpcLog).toHaveLength(0);
    expect(opsOn(h.admin, "org_features")).toHaveLength(0);
  });

  it("lists plans, payment status and each customer's balance, without ever returning the keys", async () => {
    h.credsRow = { provider: "easebuzz" };
    h.payments = { enabled: true, env: "test" };
    const res = (await call("GET", "/platform/billing")).json();
    expect(res.plans[0]).toMatchObject({ key: "basic", priceInr: 2500, messageLimit: 1000 });
    expect(res.payments).toMatchObject({ gateway: "easebuzz", enabled: true, env: "test", ready: false });
    expect(res.customers[0]).toMatchObject({ name: "Acme", planName: "Basic", balance: 40, sentInPeriod: 960, block: null });
  });

  it("a plan's price and size can be changed, and a new plan added", async () => {
    expect((await call("PUT", `/platform/plans/${PLAN}`, { priceInr: 3000, messageLimit: 1500 })).statusCode).toBe(200);
    expect(opsOn(h.admin, "billing_plans", "update")[0].payload).toMatchObject({ price_inr: 3000, message_limit: 1500 });
    expect((await call("POST", "/platform/plans", { key: "gold", name: "Gold", priceInr: 9000, messageLimit: 50000, durationDays: 30 })).statusCode).toBe(200);
    expect(opsOn(h.admin, "billing_plans", "insert")[0].payload).toMatchObject({ key: "gold", price_inr: 9000, message_limit: 50000 });
  });

  it("a paid plan can't be made free, and the trial can't be switched off or given a price", async () => {
    expect((await call("PUT", `/platform/plans/${PLAN}`, { priceInr: 0 })).statusCode).toBe(400);
    expect((await call("POST", "/platform/plans", { key: "free", name: "Free", priceInr: 0, messageLimit: 5, durationDays: 30 })).statusCode).toBe(400);
    h.isTrial = true;
    expect((await call("PUT", `/platform/plans/${PLAN}`, { active: false })).statusCode).toBe(400);
    expect((await call("PUT", `/platform/plans/${PLAN}`, { priceInr: 100 })).statusCode).toBe(400);
    expect((await call("PUT", `/platform/plans/${PLAN}`, { messageLimit: 50, durationDays: 14 })).statusCode).toBe(200);
  });

  it("online payment can't be turned on until the merchant key is saved", async () => {
    expect((await call("PUT", "/platform/payments", { enabled: true })).statusCode).toBe(400);
    expect(opsOn(h.admin, "platform_settings", "upsert")).toHaveLength(0);
  });

  it("saves the key encrypted, then payment can be turned on and switched between test and live", async () => {
    const saved = await call("PUT", "/platform/payments-key", { merchantKey: "MKEY12345", salt: "SALT12345" });
    expect(saved.statusCode).toBe(200);
    const [row] = opsOn(h.admin, "platform_credentials", "upsert");
    expect(row.payload).toMatchObject({ key: "easebuzz", provider: "easebuzz" });
    expect(JSON.stringify(row.payload)).not.toContain("MKEY12345");
    expect(JSON.stringify(row.payload)).not.toContain("SALT12345");
    expect(saved.body).not.toContain("SALT12345");

    h.credsRow = row.payload as Record<string, unknown>;
    expect((await call("PUT", "/platform/payments", { enabled: true, env: "prod" })).statusCode).toBe(200);
    expect(opsOn(h.admin, "platform_settings", "upsert")[0].payload).toMatchObject({ key: "payments", value: { enabled: true, env: "prod" } });
  });

  it("removing the key also switches online payment off", async () => {
    h.payments = { enabled: true, env: "prod" };
    expect((await call("DELETE", "/platform/payments-key")).statusCode).toBe(200);
    expect(opsOn(h.admin, "platform_settings", "upsert")[0].payload).toMatchObject({ value: { enabled: false, env: "prod" } });
  });

  it("a feature is switched on or off for one customer at a time, keeping the others", async () => {
    expect((await call("PUT", `/platform/orgs/${ORG}/features`, { feature: "betaFeatures", enabled: true })).statusCode).toBe(200);
    expect(opsOn(h.admin, "org_features", "upsert")[0].payload).toMatchObject({ org_id: ORG, flags: { betaFeatures: true }, updated_by: "u1" });
    expect((await call("PUT", `/platform/orgs/${ORG}/features`, { feature: "betaFeatures", enabled: "yes" })).statusCode).toBe(400);
    expect((await call("PUT", `/platform/orgs/${ORG}/features`, { feature: "unknownFlag", enabled: true })).statusCode).toBe(400);
  });

  it("a switch for an organization that does not exist is a plain not-found", async () => {
    h.noSuchOrg = true;
    expect((await call("PUT", `/platform/orgs/${ORG}/features`, { feature: "betaFeatures", enabled: true })).statusCode).toBe(404);
  });

  it("gives a customer a plan, adds messages, extends, or lifts the limit, through the database's own functions", async () => {
    expect((await call("PUT", `/platform/orgs/${ORG}/billing`, { planId: PLAN, addMessages: 200, extendDays: 10, unlimited: false })).statusCode).toBe(200);
    expect(h.admin.rpcLog).toEqual([
      { name: "grant_plan", args: { p_org: ORG, p_plan: PLAN } },
      { name: "adjust_org_billing", args: { p_org: ORG, p_add_messages: 200, p_extend_days: 10, p_unlimited: false } },
    ]);
  });
});
