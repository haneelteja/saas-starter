import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";
import { resetActorLimitsForTests } from "../userRateLimit.js";

const h = vi.hoisted(() => ({
  admin: null as unknown as SupabaseMock,
  user: null as unknown as SupabaseMock,
  sameAsCurrent: false,
  history: [] as { id: string; hash: string }[],
  updateError: null as { message: string } | null,
  updated: [] as { id: string; attrs: Record<string, unknown> }[],
  matchError: null as { message: string } | null,
  signedOut: [] as { token: string; scope: string }[],
}));

vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
vi.mock("../platformEmail.js", () => ({ sendPlatformEmail: async () => undefined }));
const { buildApp } = await import("../app.js");
const { hashPassword, PASSWORD_HISTORY_SIZE } = await import("../passwordHistory.js");

const headers = { authorization: "Bearer tok" };
let app: FastifyInstance;

beforeEach(async () => {
  resetActorLimitsForTests();
  h.sameAsCurrent = false;
  h.history = [];
  h.updateError = null;
  h.updated = [];
  h.matchError = null;
  h.signedOut = [];
  h.admin = createSupabaseMock({
    rpc: (name) => (name === "current_password_matches" ? (h.matchError ? { error: h.matchError } : { data: h.sameAsCurrent }) : undefined),
    users: { tok: { id: "u1", email: "me@x.com" } },
    query: (op: QueryOp) => {
      if (op.table === "password_history" && op.op === "select") return { data: h.history };
      return undefined;
    },
  });
  (h.admin.auth as any).admin.updateUserById = async (id: string, attrs: Record<string, unknown>) => {
    h.updated.push({ id, attrs });
    return { data: null, error: h.updateError };
  };
  (h.admin.auth as any).admin.signOut = async (token: string, scope: string) => {
    h.signedOut.push({ token, scope });
    return { error: null };
  };
  h.user = createSupabaseMock({ query: () => undefined });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

const setPassword = (password: string) => app.inject({ method: "POST", url: "/v1/me/password", headers, payload: { password } });

describe("setting a password", () => {
  it("sets it, marks the account as having one, and remembers only a hash", async () => {
    const res = await setPassword("Brand-New1");
    expect(res.statusCode).toBe(200);
    expect(h.updated).toEqual([{ id: "u1", attrs: { password: "Brand-New1", user_metadata: { has_password: true } } }]);
    const [saved] = opsOn(h.admin, "password_history", "insert");
    expect(saved.payload).toMatchObject({ user_id: "u1" });
    expect(JSON.stringify(saved.payload)).not.toContain("Brand-New1");
  });

  it("signs the account out of every other session once the password has changed", async () => {
    expect((await setPassword("Brand-New1")).statusCode).toBe(200);
    expect(h.signedOut).toEqual([{ token: "tok", scope: "others" }]);
  });

  it("changes nothing when it cannot tell whether the password is the one in use", async () => {
    h.matchError = { message: "database down" };
    const res = await setPassword("Brand-New1");
    expect(res.statusCode).toBe(503);
    expect(h.updated).toHaveLength(0);
    expect(opsOn(h.admin, "password_history", "insert")).toHaveLength(0);
  });

  it("refuses a password that breaks the strength rules, without touching the account", async () => {
    const res = await setPassword("weak");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("weak_password");
    expect(h.updated).toHaveLength(0);
  });

  it("refuses the password already in use", async () => {
    h.sameAsCurrent = true;
    const res = await setPassword("Current-Pass1");
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: "password_reused" });
    expect(h.updated).toHaveLength(0);
  });

  it("refuses one of the recent earlier passwords", async () => {
    h.history = [
      { id: "h2", hash: await hashPassword("Other-Pass2") },
      { id: "h1", hash: await hashPassword("Older-Pass1") },
    ];
    const res = await setPassword("Older-Pass1");
    expect(res.statusCode).toBe(409);
    expect(h.updated).toHaveLength(0);
    expect(opsOn(h.admin, "password_history", "insert")).toHaveLength(0);
  });

  it("accepts a password that isn't in the history", async () => {
    h.history = [{ id: "h1", hash: await hashPassword("Older-Pass1") }];
    expect((await setPassword("Fresh-Pass3")).statusCode).toBe(200);
  });

  it("forgets passwords older than the window", async () => {
    h.admin = createSupabaseMock({
      users: { tok: { id: "u1", email: "me@x.com" } },
      rpc: () => ({ data: false }),
      query: (op: QueryOp) => {
        if (op.table === "password_history" && op.op === "select") return { data: Array.from({ length: PASSWORD_HISTORY_SIZE + 2 }, (_, i) => ({ id: `h${i}`, hash: "x:y" })) };
        return undefined;
      },
    });
    (h.admin.auth as any).admin.updateUserById = async () => ({ data: null, error: null });
    (h.admin.auth as any).admin.signOut = async () => ({ error: null });
    const res = await setPassword("Fresh-Pass3");
    expect(res.statusCode).toBe(200);
    const removed = opsOn(h.admin, "password_history", "delete");
    expect(removed).toHaveLength(1);
    expect(removed[0].filters).toContainEqual(["in", "id", ["h5", "h6"]]);
  });

  it("passes on the reason when the auth service itself refuses the password", async () => {
    h.updateError = { message: "Password is too common" };
    const res = await setPassword("Brand-New1");
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe("Password is too common");
    expect(opsOn(h.admin, "password_history", "insert")).toHaveLength(0);
  });

  it("needs a signed-in person, and limits how often it can be tried", async () => {
    expect((await app.inject({ method: "POST", url: "/v1/me/password", payload: { password: "Brand-New1" } })).statusCode).toBe(401);
    h.sameAsCurrent = true;
    for (let i = 0; i < 10; i++) await setPassword("Current-Pass1");
    expect((await setPassword("Current-Pass1")).statusCode).toBe(429);
  });
});
