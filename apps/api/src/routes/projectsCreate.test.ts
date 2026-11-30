import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";
import { resetActorLimitsForTests } from "../userRateLimit.js";

const h = vi.hoisted(() => ({ admin: null as unknown as SupabaseMock, user: null as unknown as SupabaseMock, isAdmin: true }));
vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
const { buildApp } = await import("../app.js");

const ORG = "11111111-1111-4111-8111-111111111111";
const headers = { authorization: "Bearer tok" };
const url = `/v1/orgs/${ORG}/projects`;

let app: FastifyInstance;
beforeEach(async () => {
  resetActorLimitsForTests();
  h.isAdmin = true;
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "u@x.com" } },
    query: (op: QueryOp) => (op.table === "projects" && op.op === "insert" ? { data: { id: "p1", org_id: ORG, ...(op.payload as object) } } : undefined),
  });
  h.user = createSupabaseMock({ rpc: (name) => (name === "can_admin_org" ? { data: h.isAdmin } : undefined) });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

describe("creating a project", () => {
  it("lets an owner or admin add one to their organization", async () => {
    const res = await app.inject({ method: "POST", url, headers, payload: { name: "Acme", brand: "Acme Co" } });
    expect(res.statusCode).toBe(201);
    expect(opsOn(h.admin, "projects").find((o) => o.op === "insert")?.payload).toMatchObject({ org_id: ORG, name: "Acme", brand: "Acme Co" });
  });

  it("refuses anyone who is not an owner or admin, without writing anything", async () => {
    h.isAdmin = false;
    const res = await app.inject({ method: "POST", url, headers, payload: { name: "Acme" } });
    expect(res.statusCode).toBe(403);
    expect(opsOn(h.admin, "projects").some((o) => o.op === "insert")).toBe(false);
  });

  it("needs a name", async () => {
    expect((await app.inject({ method: "POST", url, headers, payload: { name: "  " } })).statusCode).toBe(400);
  });
});
