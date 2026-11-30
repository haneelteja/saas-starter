import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";
import { resetActorLimitsForTests } from "../userRateLimit.js";

const h = vi.hoisted(() => ({
  admin: null as unknown as SupabaseMock,
  user: null as unknown as SupabaseMock,
  project: { id: "p1", org_id: "o1" } as Record<string, unknown> | null,
  quota: "ok" as string,
  canWrite: true,
  connections: [] as unknown[],
  answer: "42" as string | Error,
}));
vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
vi.mock("@app/providers", async (orig) => ({
  ...(await orig<typeof import("@app/providers")>()),
  getAiCompleter: () => async () => {
    if (h.answer instanceof Error) throw h.answer;
    return h.answer;
  },
}));
vi.mock("../aiRouter.js", () => ({
  estimateTokens: () => ({ prompt: 1, completion: 1 }),
  getAiConnections: async () => h.connections,
  selectProviderAndModel: async (_db: unknown, c: { provider: string; credentials: object }[]) => c[0],
}));
vi.mock("../platformEmail.js", () => ({ sendPlatformEmail: async () => undefined }));
const { buildApp } = await import("../app.js");

const P = "11111111-1111-4111-8111-111111111111";
const headers = { authorization: "Bearer tok" };
const ask = (prompt = "What is 6 x 7?") => app.inject({ method: "POST", url: `/v1/projects/${P}/ai/ask`, headers, payload: { prompt } });

let app: FastifyInstance;
beforeEach(async () => {
  resetActorLimitsForTests();
  h.project = { id: P, org_id: "o1" };
  h.quota = "ok";
  h.canWrite = true;
  h.connections = [{ provider: "anthropic", credentials: { apiKey: "k" } }];
  h.answer = "42";
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "u@x.com" } },
    rpc: (name) => (name === "reserve_message_quota" ? { data: h.quota } : undefined),
    query: (op: QueryOp) => (op.table === "usage_counters" ? { data: [] } : undefined),
  });
  h.user = createSupabaseMock({ rpc: (name) => (name === "can_write_project" ? { data: h.canWrite } : undefined), query: (op: QueryOp) => (op.table === "projects" ? { data: h.project } : undefined) });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

const rpcs = (name: string) => h.admin.rpcLog.filter((r) => r.name === name);

describe("the example feature: ask the AI", () => {
  it("takes one credit, asks the organization's provider and records the usage", async () => {
    const res = await ask();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ answer: "42", provider: "anthropic" });
    expect(rpcs("reserve_message_quota")).toHaveLength(1);
    expect(rpcs("refund_message_quota")).toHaveLength(0);
    expect(rpcs("increment_usage_counter")).toHaveLength(1);
  });

  it("is a 404 for a project the person cannot see, and charges nothing", async () => {
    h.project = null;
    expect((await ask()).statusCode).toBe(404);
    expect(rpcs("reserve_message_quota")).toHaveLength(0);
  });

  it("stops and puts usage on hold when the plan is used up or has ended", async () => {
    h.quota = "exhausted";
    const res = await ask();
    expect(res.statusCode).toBe(402);
    expect(res.json()).toMatchObject({ error: "plan_limit", reason: "exhausted" });
    expect(rpcs("hold_org_sends")).toHaveLength(1);
    expect(rpcs("increment_usage_counter")).toHaveLength(0);
  });

  it("only says so when usage was already on hold, without holding it again", async () => {
    h.quota = "held";
    expect((await ask()).statusCode).toBe(402);
    expect(rpcs("hold_org_sends")).toHaveLength(0);
  });

  it("gives the credit back when there is no AI provider to use", async () => {
    h.connections = [];
    const res = await ask();
    expect(res.statusCode).toBe(400);
    expect(rpcs("refund_message_quota")).toHaveLength(1);
  });

  it("gives the credit back when the provider fails, and does not leak the reason", async () => {
    h.answer = new Error("401 invalid x-api-key sk-secret");
    const res = await ask();
    expect(res.statusCode).toBe(502);
    expect(JSON.stringify(res.json())).not.toContain("sk-secret");
    expect(rpcs("refund_message_quota")).toHaveLength(1);
    expect(rpcs("increment_usage_counter")).toHaveLength(0);
  });

  it("lets a viewer read the project but not spend its credits", async () => {
    h.canWrite = false;
    expect((await ask()).statusCode).toBe(403);
    expect(rpcs("reserve_message_quota")).toHaveLength(0);
  });

  it("needs a prompt", async () => {
    expect((await ask("   ")).statusCode).toBe(400);
  });
});

void opsOn;
