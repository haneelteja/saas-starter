import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, hasFilter, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";

const h = vi.hoisted(() => ({
  admin: null as unknown as SupabaseMock,
  user: null as unknown as SupabaseMock,
  isPlatformAdmin: true,
  settings: {} as Record<string, Record<string, unknown>>,
  keyRow: null as Record<string, unknown> | null,
  testerOk: true,
}));
vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
vi.mock("@app/providers", async (orig) => ({
  ...(await orig<typeof import("@app/providers")>()),
  getConnectionTester: () => async () => (h.testerOk ? { ok: true } : { ok: false, error: "401 invalid key" }),
}));
vi.mock("../platformEmail.js", () => ({ sendPlatformEmail: async () => undefined }));
const { buildApp } = await import("../app.js");

const ORG = "22222222-2222-4222-8222-222222222222";
const headers = { authorization: "Bearer tok" };

let app: FastifyInstance;
beforeEach(async () => {
  process.env.CREDENTIAL_VAULT_MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
  h.isPlatformAdmin = true;
  h.settings = {};
  h.keyRow = null;
  h.testerOk = true;
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "u@x.com" } },
    query: (op: QueryOp) => {
      if (op.table === "platform_settings" && op.op === "select") {
        const key = Object.keys(h.settings).find((k) => hasFilter(op, "eq", "key", k));
        return { data: key ? { value: h.settings[key] } : null };
      }
      if (op.table === "platform_credentials" && op.op === "select") return { data: h.keyRow };
      if (op.table === "organizations") return { data: [{ id: ORG, name: "Acme" }, { id: "33333333-3333-4333-8333-333333333333", name: "Beta" }] };
      if (op.table === "platform_ai_usage") return { data: [{ org_id: ORG, calls: 7 }] };
      if (op.table === "platform_org_limits") return { data: [] };
      return undefined;
    },
  });
  h.user = createSupabaseMock({ rpc: (name) => (name === "is_platform_admin" ? { data: h.isPlatformAdmin } : undefined), query: () => undefined });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

const get = (url: string) => app.inject({ method: "GET", url: `/v1${url}`, headers });
const put = (url: string, payload: object) => app.inject({ method: "PUT", url: `/v1${url}`, headers, payload });
const del = (url: string) => app.inject({ method: "DELETE", url: `/v1${url}`, headers });

describe("who can use the platform console", () => {
  it("tells anyone whether they're a platform admin", async () => {
    expect((await get("/platform/me")).json()).toEqual({ isPlatformAdmin: true });
    h.isPlatformAdmin = false;
    expect((await get("/platform/me")).json()).toEqual({ isPlatformAdmin: false });
  });

  it("refuses every console route to someone who isn't, without touching anything", async () => {
    h.isPlatformAdmin = false;
    const calls = [
      get("/platform/settings"),
      put("/platform/settings", { ai: { enabled: true } }),
      put("/platform/ai-key", { provider: "openrouter", apiKey: "k" }),
      del("/platform/ai-key"),
      put("/platform/email-templates/invite", { subject: "x" }),
      del("/platform/email-templates/invite"),
      get("/platform/usage"),
      put(`/platform/orgs/${ORG}/limits`, { aiMonthlyCalls: 5 }),
    ];
    for (const res of await Promise.all(calls)) expect(res.statusCode).toBe(403);
    expect(opsOn(h.admin, "platform_settings")).toHaveLength(0);
    expect(opsOn(h.admin, "platform_credentials")).toHaveLength(0);
    expect(opsOn(h.admin, "platform_email_templates")).toHaveLength(0);
    expect(opsOn(h.admin, "platform_org_limits")).toHaveLength(0);
  });
});

describe("settings", () => {
  it("saves settings, keeping what wasn't changed", async () => {
    h.settings.ai = { enabled: true, provider: "anthropic", model: "", defaultMonthlyCallsPerOrg: 50 };
    const res = await put("/platform/settings", { ai: { defaultMonthlyCallsPerOrg: 120 } });
    expect(res.statusCode).toBe(200);
    const saved = opsOn(h.admin, "platform_settings", "upsert").map((o) => o.payload as { key: string; value: Record<string, unknown>; updated_by: string });
    expect(saved.find((s) => s.key === "ai")?.value).toMatchObject({ enabled: true, provider: "anthropic", defaultMonthlyCallsPerOrg: 120 });
    expect(saved.every((s) => s.updated_by === "u1")).toBe(true);
  });

  it("rejects a nonsense monthly allowance", async () => {
    expect((await put("/platform/settings", { ai: { defaultMonthlyCallsPerOrg: -5 } })).statusCode).toBe(400);
    expect((await put("/platform/settings", { ai: { provider: "skynet" } })).statusCode).toBe(400);
  });
});

describe("the platform's AI key", () => {
  it("is tested first, then stored encrypted, and never sent back", async () => {
    const res = await put("/platform/ai-key", { provider: "openrouter", apiKey: "sk-secret-123" });
    expect(res.statusCode).toBe(200);
    const [row] = opsOn(h.admin, "platform_credentials", "upsert");
    expect(row.payload).toMatchObject({ key: "ai", provider: "openrouter" });
    expect(JSON.stringify(row.payload)).not.toContain("sk-secret-123");
    expect(res.body).not.toContain("sk-secret-123");

    h.keyRow = { provider: "openrouter", updated_at: "2026-11-27T00:00:00Z" };
    const settings = (await get("/platform/settings")).json();
    expect(settings.ai).toMatchObject({ keySet: true, keyProvider: "openrouter" });
    expect(JSON.stringify(settings)).not.toContain("sk-secret-123");
  });

  it("isn't saved when the provider rejects it", async () => {
    h.testerOk = false;
    const res = await put("/platform/ai-key", { provider: "openrouter", apiKey: "bad" });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/didn't work/);
    expect(opsOn(h.admin, "platform_credentials")).toHaveLength(0);
  });
});

describe("platform email wording", () => {
  it("lists each email with its built-in wording and any change", async () => {
    const t = (await get("/platform/settings")).json().templates as { key: string; subject: string; override: unknown }[];
    expect(t.map((x) => x.key)).toEqual(["invite", "welcome", "connection_alert"]);
    expect(t[0].subject).toMatch(/invited you/);
    expect(t.every((x) => x.override === null)).toBe(true);
  });

  it("saves changed wording and can put the built-in back", async () => {
    expect((await put("/platform/email-templates/invite", { subject: "Join {{org}}", body: "Hi from {{inviter}}" })).statusCode).toBe(200);
    expect(opsOn(h.admin, "platform_email_templates", "upsert")[0].payload).toMatchObject({ key: "invite", subject: "Join {{org}}", body: "Hi from {{inviter}}" });
    expect((await del("/platform/email-templates/invite")).statusCode).toBe(200);
    expect(opsOn(h.admin, "platform_email_templates", "delete")).toHaveLength(1);
  });

  it("won't take an unknown email or an empty subject", async () => {
    expect((await put("/platform/email-templates/newsletter", { subject: "x" })).statusCode).toBe(400);
    expect((await put("/platform/email-templates/invite", { subject: "  " })).statusCode).toBe(400);
  });
});

describe("monthly allowance per customer", () => {
  it("shows each organization's use of the platform's key against its allowance, heaviest first", async () => {
    h.settings.ai = { defaultMonthlyCallsPerOrg: 40 };
    const res = (await get("/platform/usage")).json();
    expect(res.defaultLimit).toBe(40);
    expect(res.organizations[0]).toMatchObject({ name: "Acme", used: 7, limit: 40, hasOverride: false });
    expect(res.organizations[1]).toMatchObject({ name: "Beta", used: 0 });
  });

  it("sets one organization's allowance, and clears it back to the default", async () => {
    expect((await put(`/platform/orgs/${ORG}/limits`, { aiMonthlyCalls: 200 })).statusCode).toBe(200);
    expect(opsOn(h.admin, "platform_org_limits", "upsert")[0].payload).toMatchObject({ org_id: ORG, ai_monthly_calls: 200 });
    expect((await put(`/platform/orgs/${ORG}/limits`, { aiMonthlyCalls: null })).statusCode).toBe(200);
    expect(opsOn(h.admin, "platform_org_limits", "delete")).toHaveLength(1);
  });
});
