import { describe, expect, it, vi } from "vitest";
import { canOrgSend, reserveMessageQuota, sendingBlock } from "./billing.js";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const future = "2026-12-01T00:00:00Z";
const past = "2026-11-20T00:00:00Z";

describe("why an organization can't send", () => {
  it("can send with messages left in the period", () => {
    expect(sendingBlock({ balance: 1, period_end: future, unlimited: false, held: false }, NOW)).toBeNull();
  });
  it("is blocked with no messages left", () => {
    expect(sendingBlock({ balance: 0, period_end: future, unlimited: false, held: false }, NOW)).toBe("exhausted");
  });
  it("is blocked once the period is over, however many messages are left", () => {
    expect(sendingBlock({ balance: 500, period_end: past, unlimited: false, held: false }, NOW)).toBe("expired");
  });
  it("a hold wins over everything: it stays until someone resumes", () => {
    expect(sendingBlock({ balance: 500, period_end: future, unlimited: false, held: true }, NOW)).toBe("held");
  });
  it("an unlimited organization is never blocked by balance or date", () => {
    expect(sendingBlock({ balance: 0, period_end: past, unlimited: true, held: false }, NOW)).toBeNull();
  });
});

const dbWith = (row: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }) });

describe("checking before queueing work", () => {
  it("never stops a customer over a missing billing row", async () => {
    expect(await canOrgSend(dbWith(null), "o1")).toEqual({ ok: true });
  });
  it("says why when blocked", async () => {
    expect(await canOrgSend(dbWith({ balance: 0, period_end: "2999-01-01T00:00:00Z", unlimited: false, held: false }), "o1")).toEqual({ ok: false, reason: "exhausted" });
  });
});

describe("counting a message", () => {
  const rpcDb = (result: { data?: unknown; error?: unknown }) => ({ rpc: vi.fn(async () => result) });
  it("passes the answer through", async () => {
    expect(await reserveMessageQuota(rpcDb({ data: "ok" }), "o1", "m1")).toBe("ok");
    expect(await reserveMessageQuota(rpcDb({ data: "exhausted" }), "o1", "m1")).toBe("exhausted");
    expect(await reserveMessageQuota(rpcDb({ data: "expired" }), "o1", "m1")).toBe("expired");
    expect(await reserveMessageQuota(rpcDb({ data: "held" }), "o1", "m1")).toBe("held");
  });
  it("a database error is never treated as permission to send", async () => {
    await expect(reserveMessageQuota(rpcDb({ error: new Error("down") }), "o1", "m1")).rejects.toThrow("down");
  });
});
