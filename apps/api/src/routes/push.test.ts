import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createSupabaseMock, hasFilter, opsOn, type QueryOp, type SupabaseMock } from "../test/supabaseMock.js";

const h = vi.hoisted(() => ({
  admin: null as unknown as SupabaseMock,
  user: null as unknown as SupabaseMock,
  configured: true,
  existing: [] as { id: string; endpoint: string; p256dh: string; auth: string }[],
  prefsRow: null as null | Record<string, unknown>,
  visibleProjects: [] as { id: string }[],
  sendResults: [] as { ok: boolean; gone?: boolean }[],
  sent: [] as unknown[],
}));
vi.mock("@app/db", async (orig) => ({ ...(await orig<typeof import("@app/db")>()), createAdminClient: () => h.admin, createAnonClient: () => h.user }));
vi.mock("@app/providers", async (orig) => ({
  ...(await orig<typeof import("@app/providers")>()),
  webPushConfigured: () => h.configured,
  webPushPublicKey: () => "PUBLIC",
  sendWebPush: async (sub: unknown) => {
    h.sent.push(sub);
    return (h.sendResults.shift() ?? { ok: true }) as never;
  },
}));
vi.mock("../platformEmail.js", () => ({ sendPlatformEmail: async () => undefined }));
const { buildApp } = await import("../app.js");

const headers = { authorization: "Bearer tok" };
const GOOD = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "BPublicKeyValue", auth: "authSecret" } };

let app: FastifyInstance;
beforeEach(async () => {
  h.configured = true;
  h.existing = [];
  h.prefsRow = null;
  h.visibleProjects = [];
  h.sendResults = [];
  h.sent = [];
  h.admin = createSupabaseMock({
    users: { tok: { id: "u1", email: "u@x.com" } },
    query: (op: QueryOp) => (op.table === "push_subscriptions" && op.op === "select" ? { data: h.existing } : undefined),
  });
  h.user = createSupabaseMock({
    query: (op: QueryOp) => {
      if (op.table === "push_preferences") return { data: h.prefsRow };
      if (op.table === "projects") return { data: h.visibleProjects };
      return undefined;
    },
  });
  app = await buildApp();
});
afterEach(async () => {
  await app.close();
});

const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload: payload as never });

describe("alerts on a device", () => {
  it("tells the browser whether alerts are available and the public key", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/push/config", headers });
    expect(res.json()).toEqual({ enabled: true, publicKey: "PUBLIC" });
  });

  it("saves a device for the signed-in person", async () => {
    const res = await post("/v1/push/subscriptions", GOOD);
    expect(res.statusCode).toBe(201);
    const up = opsOn(h.admin, "push_subscriptions").find((o) => o.op === "upsert");
    expect(up?.payload).toMatchObject({ user_id: "u1", endpoint: GOOD.endpoint, p256dh: "BPublicKeyValue", auth: "authSecret" });
  });

  it("refuses an address that is not a push service", async () => {
    const res = await post("/v1/push/subscriptions", { ...GOOD, endpoint: "https://169.254.169.254/x" });
    expect(res.statusCode).toBe(400);
    expect(opsOn(h.admin, "push_subscriptions").some((o) => o.op === "upsert")).toBe(false);
  });

  it("limits how many devices one person can add, but lets a known one update", async () => {
    h.existing = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, endpoint: `https://fcm.googleapis.com/fcm/send/${i}`, p256dh: "p", auth: "a" }));
    expect((await post("/v1/push/subscriptions", GOOD)).statusCode).toBe(400);
    h.existing[0].endpoint = GOOD.endpoint;
    expect((await post("/v1/push/subscriptions", GOOD)).statusCode).toBe(201);
  });

  it("says plainly when the server has no keys", async () => {
    h.configured = false;
    expect((await post("/v1/push/subscriptions", GOOD)).statusCode).toBe(503);
    expect((await post("/v1/push/test")).statusCode).toBe(503);
  });

  it("removes only the caller's own device", async () => {
    const res = await app.inject({ method: "DELETE", url: "/v1/push/subscriptions", headers, payload: { endpoint: GOOD.endpoint } });
    expect(res.statusCode).toBe(200);
    const del = opsOn(h.admin, "push_subscriptions").find((o) => o.op === "delete");
    expect(hasFilter(del!, "eq", "user_id", "u1")).toBe(true);
    expect(hasFilter(del!, "eq", "endpoint", GOOD.endpoint)).toBe(true);
  });

  it("sends a test alert to the caller's devices and forgets one that is gone", async () => {
    h.existing = [
      { id: "s1", endpoint: "https://fcm.googleapis.com/fcm/send/1", p256dh: "p", auth: "a" },
      { id: "s2", endpoint: "https://fcm.googleapis.com/fcm/send/2", p256dh: "p", auth: "a" },
    ];
    h.sendResults = [{ ok: true }, { ok: false, gone: true }];
    const res = await post("/v1/push/test");
    expect(res.json()).toMatchObject({ ok: true, sent: 1 });
    const del = opsOn(h.admin, "push_subscriptions").find((o) => o.op === "delete");
    expect(hasFilter(del!, "eq", "id", "s2")).toBe(true);
  });

  it("asks the person to turn alerts on first when there is no device", async () => {
    expect((await post("/v1/push/test")).statusCode).toBe(400);
  });
});

describe("alert preferences", () => {
  const P1 = "11111111-1111-4111-8111-111111111111";
  const P2 = "22222222-2222-4222-8222-222222222222";
  const put = (payload: unknown) => app.inject({ method: "PUT", url: "/v1/push/preferences", headers, payload: payload as never });

  it("starts from the defaults", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/push/preferences", headers });
    expect(res.json()).toEqual({ updates: true, attention: true, hideDetails: false, mutedProjectIds: [] });
  });

  it("reads what the person saved", async () => {
    h.prefsRow = { updates: false, attention: true, hide_details: true, muted_project_ids: [P1] };
    const res = await app.inject({ method: "GET", url: "/v1/push/preferences", headers });
    expect(res.json()).toEqual({ updates: false, attention: true, hideDetails: true, mutedProjectIds: [P1] });
  });

  it("saves them for the signed-in person, keeping only projects they can see", async () => {
    h.visibleProjects = [{ id: P1 }];
    const res = await put({ updates: true, attention: false, hideDetails: true, mutedProjectIds: [P1, P2, P1] });
    expect(res.statusCode).toBe(200);
    expect(res.json().mutedProjectIds).toEqual([P1]);
    const up = opsOn(h.admin, "push_preferences").find((o) => o.op === "upsert");
    expect(up?.payload).toMatchObject({ user_id: "u1", updates: true, attention: false, hide_details: true, muted_project_ids: [P1] });
  });

  it("refuses a malformed request", async () => {
    expect((await put({ updates: "yes" })).statusCode).toBe(400);
    expect((await put({ updates: true, attention: true, hideDetails: false, mutedProjectIds: ["nope"] })).statusCode).toBe(400);
  });
});
