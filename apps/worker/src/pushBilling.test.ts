import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "pino";

// ---- fakes for Redis, the database and the sender ----
const h = vi.hoisted(() => ({
  redis: new Map<string, string>(),
  sets: new Map<string, Set<string>>(),
  billing: [] as Record<string, unknown>[],
  members: [] as Record<string, unknown>[],
  subs: [] as Record<string, unknown>[],
  prefs: [] as Record<string, unknown>[],
  prefsError: null as null | { message: string },
  membersError: null as null | { message: string },
  sent: [] as { sub: string; payload: { title: string; tag?: string; url?: string } }[],
}));
vi.mock("./redis.js", () => ({
  getRedisConnection: () => ({
    get: async (k: string) => h.redis.get(k) ?? null,
    set: async (k: string, v: string) => void h.redis.set(k, v),
    getset: async (k: string, v: string) => {
      const old = h.redis.get(k) ?? null;
      h.redis.set(k, v);
      return old;
    },
    sadd: async (k: string, v: string) => void (h.sets.get(k) ?? h.sets.set(k, new Set()).get(k)!).add(v),
    srem: async (k: string, v: string) => void h.sets.get(k)?.delete(v),
    smembers: async (k: string) => [...(h.sets.get(k) ?? [])],
  }),
}));
vi.mock("@app/providers", () => ({
  webPushConfigured: () => true,
  sendWebPush: async (sub: { id: string }, payload: { title: string; tag?: string; url?: string }) => {
    h.sent.push({ sub: sub.id, payload });
    return { ok: true };
  },
}));
vi.mock("@app/db", async (orig) => {
  const real = await orig<typeof import("@app/db")>();
  const table = (name: string) => {
    const rows = () => (name === "org_billing" ? h.billing : name === "memberships" ? h.members : name === "push_subscriptions" ? h.subs : name === "push_preferences" ? h.prefs : []);
    const b: Record<string, unknown> = {};
    const result = () => ({ data: rows(), error: name === "push_preferences" ? h.prefsError : name === "memberships" ? h.membersError : null });
    for (const m of ["select", "in", "eq", "or", "order", "update", "delete"]) b[m] = () => b;
    b.range = () => Promise.resolve(result());
    b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
    return b;
  };
  return { ...real, createAdminClient: () => ({ from: table }) };
});
const { billingAlert, billingTransition, runBillingAlertTick, SEEDED_KEY, STOPPED_SET_KEY } = await import("./pushBilling.js");

const log = { warn: () => undefined, error: () => undefined, info: () => undefined } as unknown as Logger;
const past = "2020-01-01T00:00:00Z";
const stoppedOrg = (id: string, over: Record<string, unknown> = {}) => ({ org_id: id, balance: 0, period_end: "2099-01-01T00:00:00Z", unlimited: false, held: false, ...over });

beforeEach(() => {
  h.redis.clear();
  h.sets.clear();
  h.billing = [];
  h.members = [{ user_id: "u1", role: "owner" }];
  h.subs = [{ id: "s1", user_id: "u1", endpoint: "https://fcm.googleapis.com/x", p256dh: "p", auth: "a" }];
  h.prefs = [];
  h.prefsError = null;
  h.membersError = null;
  h.sent = [];
});

describe("billingTransition", () => {
  it("announces when usage has just stopped, nothing remembered counting as fine until now", () => {
    expect(billingTransition("ok", "exhausted")).toEqual({ announce: "exhausted", remember: "exhausted" });
    expect(billingTransition(null, "held")).toEqual({ announce: "held", remember: "held" });
  });

  it("stays quiet while the same problem continues, and says nothing while usage is fine", () => {
    expect(billingTransition("exhausted", "exhausted").announce).toBeNull();
    expect(billingTransition(null, null)).toEqual({ announce: null, remember: "ok" });
  });

  it("announces again when the reason changes, and after it was fixed in between", () => {
    expect(billingTransition("held", "expired").announce).toBe("expired");
    expect(billingTransition(billingTransition("exhausted", null).remember, "exhausted").announce).toBe("exhausted");
  });
});

describe("billingAlert", () => {
  it("opens the dashboard's attention list, with a tag per organization so two organizations do not replace each other", () => {
    expect(billingAlert("held", "o1")).toMatchObject({ url: "/dashboard?org=o1#attention", tag: "sending-stopped-o1" });
    expect(billingAlert("held", "o2").tag).not.toBe(billingAlert("held", "o1").tag);
  });
});

describe("runBillingAlertTick", () => {
  it("on the first look only records who is already stopped, so a deploy sends no alerts", async () => {
    h.billing = [stoppedOrg("o1"), stoppedOrg("o2", { held: true })];
    await runBillingAlertTick(log);
    expect(h.sent).toEqual([]);
    expect(h.redis.get(SEEDED_KEY)).toBe("1");
    expect(h.redis.get("push:billing:o1")).toBe("exhausted");
    expect(h.redis.get("push:billing:o2")).toBe("held");
  });

  it("announces a new stop once, to owners and admins, and not again while it continues", async () => {
    await runBillingAlertTick(log); // first look: nothing stopped
    h.billing = [stoppedOrg("o1", { period_end: past, balance: 50 })];
    await runBillingAlertTick(log);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].payload).toMatchObject({ title: "Your plan has ended", tag: "sending-stopped-o1" });
    await runBillingAlertTick(log);
    expect(h.sent).toHaveLength(1);
  });

  it("announces again when usage stops a second time after it recovered", async () => {
    await runBillingAlertTick(log);
    h.billing = [stoppedOrg("o1")];
    await runBillingAlertTick(log);
    h.billing = []; // topped up
    await runBillingAlertTick(log);
    expect(h.redis.get("push:billing:o1")).toBe("ok");
    expect(h.sets.get(STOPPED_SET_KEY)?.has("o1")).toBe(false);
    h.billing = [stoppedOrg("o1")];
    await runBillingAlertTick(log);
    expect(h.sent).toHaveLength(2);
  });

  it("respects a person who turned usage-problem alerts off", async () => {
    await runBillingAlertTick(log);
    h.prefs = [{ user_id: "u1", attention: false }];
    h.billing = [stoppedOrg("o1")];
    await runBillingAlertTick(log);
    expect(h.sent).toEqual([]);
  });

  it("still alerts with the defaults when the preferences cannot be read (a migration not applied yet)", async () => {
    await runBillingAlertTick(log);
    h.billing = [stoppedOrg("o1")];
    h.prefsError = { message: "column attention does not exist" };
    await runBillingAlertTick(log);
    expect(h.sent).toHaveLength(1);
  });

  it("does not lose the alert when the members lookup fails: nothing is claimed, so the next tick tries again", async () => {
    await runBillingAlertTick(log);
    h.billing = [stoppedOrg("o1"), stoppedOrg("o2")];
    h.membersError = { message: "connection reset" };
    await runBillingAlertTick(log);
    expect(h.sent).toEqual([]);
    expect(h.redis.get("push:billing:o1")).toBeUndefined();
    h.membersError = null;
    await runBillingAlertTick(log);
    expect(h.sent.map((s) => s.payload.tag).sort()).toEqual(["sending-stopped-o1", "sending-stopped-o2"]);
  });

  it("tracks an organization with nobody to tell, without failing", async () => {
    await runBillingAlertTick(log);
    h.members = [];
    h.billing = [stoppedOrg("o1")];
    await runBillingAlertTick(log);
    expect(h.sent).toEqual([]);
    expect(h.redis.get("push:billing:o1")).toBe("exhausted");
  });
});
