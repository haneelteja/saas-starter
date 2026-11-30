import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, type SupabaseMock } from "./test/supabaseMock.js";
import { resetActorLimitsForTests } from "./userRateLimit.js";

const h = vi.hoisted(() => ({ admin: null as unknown as SupabaseMock, user: null as unknown as SupabaseMock }));
vi.mock("@app/db", async (orig) => ({
  ...(await orig<typeof import("@app/db")>()),
  createAdminClient: () => h.admin,
  createAnonClient: () => h.user,
}));
const { buildApp } = await import("./app.js");

let app: FastifyInstance;
beforeEach(async () => {
  resetActorLimitsForTests();
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "u@x.com" } },
    query: (op) => (op.table === "organizations" ? { data: { id: "org-new", name: "N" } } : undefined),
  });
  h.user = createSupabaseMock();
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

describe("API hardening", () => {
  it("never echoes internal error detail on a 5xx", async () => {
    app.get("/boom", async () => {
      throw new Error("Unexpected token at position 3");
    });
    const res = await app.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    const body = res.json();
    expect(body).toMatchObject({ error: "internal_error", message: "Something went wrong. Please try again." });
    expect(body.message).not.toMatch(/JSON|Unexpected token|position/i);
    expect(body.requestId).toBeTruthy();
  });

  it("sends security headers", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toBeTruthy();
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  it("rate-limits org creation per user", async () => {
    const create = () => app.inject({ method: "POST", url: "/v1/orgs", headers: { authorization: "Bearer tok" }, payload: { name: "Acme" } });
    for (let i = 0; i < 5; i++) expect((await create()).statusCode).toBe(201);
    const sixth = await create();
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json().error).toBe("rate_limited");
  });

  it("applies a global per-caller limit, with the health check exempt", async () => {
    let last = 0;
    for (let i = 0; i < 1001; i++) last = (await app.inject({ method: "GET", url: "/v1/me" })).statusCode;
    expect(last).toBe(429);
    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
  });
});
