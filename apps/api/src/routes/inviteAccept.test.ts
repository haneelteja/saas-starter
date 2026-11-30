import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";

const h = vi.hoisted(() => ({ admin: null as unknown as SupabaseMock, existingRole: null as string | null }));
vi.mock("@app/db", async (orig) => ({
  ...(await orig<typeof import("@app/db")>()),
  createAdminClient: () => h.admin,
  createAnonClient: () => createSupabaseMock(),
}));
const { buildApp } = await import("../app.js");

const P1 = "11111111-1111-4111-8111-111111111111";

function world(existingRole: string | null) {
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "client@acme.com" } },
    query: (op: QueryOp) => {
      if (op.table === "invites" && op.op === "select")
        return {
          data: { id: "inv1", org_id: "org1", email: "client@acme.com", role: "project_viewer", status: "pending", expires_at: new Date(Date.now() + 1e6).toISOString(), project_ids: [P1] },
        };
      if (op.table === "memberships" && op.op === "select") return { data: existingRole ? { id: "m1", role: existingRole } : null };
      if (op.table === "memberships" && op.op === "insert") return { data: { id: "m-new" } };
      if (op.table === "projects") return { data: [{ id: P1 }] };
      return undefined;
    },
  });
}

let app: FastifyInstance;
beforeEach(async () => {
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});
const accept = () => app.inject({ method: "POST", url: "/v1/invites/accept", headers: { authorization: "Bearer tok" }, payload: { token: "t" } });

describe("invite accept", () => {
  it("an existing project_viewer re-accepting doesn't hit a primary-key conflict (upsert, not insert)", async () => {
    world("project_viewer");
    const res = await accept();
    expect(res.statusCode).toBe(200);
    expect(opsOn(h.admin, "project_client_access", "insert")).toHaveLength(0);
    expect(opsOn(h.admin, "project_client_access", "upsert")).toHaveLength(1);
  });

  it("doesn't add project scoping for an existing admin", async () => {
    world("admin");
    await accept();
    expect(opsOn(h.admin, "project_client_access")).toHaveLength(0);
    expect(opsOn(h.admin, "memberships", "insert")).toHaveLength(0);
  });

  it("a new project_viewer gets their projects", async () => {
    world(null);
    await accept();
    expect(opsOn(h.admin, "memberships", "insert")).toHaveLength(1);
    expect((opsOn(h.admin, "project_client_access", "upsert")[0].payload as unknown[]).length).toBe(1);
  });
});
