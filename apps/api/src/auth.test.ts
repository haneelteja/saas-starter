import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, type SupabaseMock } from "./test/supabaseMock.js";

const h = vi.hoisted(() => ({ admin: null as unknown as SupabaseMock, user: null as unknown as SupabaseMock, liveCalls: 0, sessionAlive: true }));
vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
vi.mock("./platformEmail.js", () => ({ sendPlatformEmail: async () => undefined }));
const { buildApp } = await import("./app.js");

const headers = { authorization: "Bearer tok" };
let app: FastifyInstance;

beforeEach(async () => {
  h.liveCalls = 0;
  h.sessionAlive = true;
  h.admin = createSupabaseMock({ users: { tok: { id: "u1", email: "me@x.com" } }, query: () => undefined });
  // The live check (a call to Supabase Auth) is counted, and can say the session has been revoked.
  const realGetUser = h.admin.auth.getUser;
  h.admin.auth.getUser = async (token: string) => {
    h.liveCalls++;
    return h.sessionAlive ? realGetUser(token) : { data: { user: null }, error: { message: "session revoked" } };
  };
  h.user = createSupabaseMock({ rpc: (name) => (name === "is_platform_admin" ? { data: true } : undefined), query: () => undefined });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

describe("signing in to the API", () => {
  it("an ordinary request is accepted from the token's own claims, without asking Supabase Auth about the session", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/platform/me", headers });
    expect(res.statusCode).toBe(200);
    expect(h.liveCalls).toBe(0);
  });

  it("a missing, unknown or wrong-kind token is refused", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/platform/me" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/platform/me", headers: { authorization: "Bearer nope" } })).statusCode).toBe(401);
    // A token that verifies but isn't a signed-in person's (for example the public anon key) has no standing.
    h.admin.auth.getClaims = async () => ({ data: { claims: { sub: "u1", email: "me@x.com", role: "anon" } }, error: null });
    expect((await app.inject({ method: "GET", url: "/v1/platform/me", headers })).statusCode).toBe(401);
  });
});

describe("actions that must not outlive a revoked session", () => {
  const sensitive = [
    () => app.inject({ method: "POST", url: "/v1/me/password", headers, payload: { password: "Brand-New1" } }),
    () => app.inject({ method: "GET", url: "/v1/platform/settings", headers }),
    () => app.inject({ method: "POST", url: "/v1/orgs/22222222-2222-4222-8222-222222222222/billing/checkout", headers, payload: { planId: "33333333-3333-4333-8333-333333333333", phone: "9876543210" } }),
  ];

  it("check with Supabase Auth that the session is still alive, and refuse when it was revoked", async () => {
    h.sessionAlive = false;
    for (const call of sensitive) expect((await call()).statusCode).toBe(401);
    expect(h.liveCalls).toBe(sensitive.length);
  });
});
