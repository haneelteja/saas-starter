import { describe, expect, it } from "vitest";
import { FAILURES_BEFORE_BROKEN, HEALTH_CHECK_EVERY_MS, isHealthCheckDue, nextHealth, outcomeOf } from "./connectionHealth";

describe("outcomeOf", () => {
  it("a good check is ok", () => expect(outcomeOf({ ok: true })).toBe("ok"));
  it("a rejected key or token is a failure", () => {
    expect(outcomeOf({ ok: false, error: "Provider responded 401" })).toBe("failed");
    expect(outcomeOf({ ok: false, error: "Provider responded 400" })).toBe("failed");
    expect(outcomeOf({ ok: false, error: "apiKey is required" })).toBe("failed");
  });
  it("a temporary problem says nothing about the credentials", () => {
    expect(outcomeOf({ ok: false, error: "Provider responded 503" })).toBe("unknown");
    expect(outcomeOf({ ok: false, error: "Provider responded 429" })).toBe("unknown");
    expect(outcomeOf({ ok: false, error: "fetch failed" })).toBe("unknown");
  });
});

describe("nextHealth", () => {
  it("only declares a connection broken after several failures in a row", () => {
    let state = { failures: 0, broken: false };
    for (let i = 1; i < FAILURES_BEFORE_BROKEN; i++) {
      state = nextHealth(state.failures, "failed");
      expect(state.broken).toBe(false);
      expect(state.failures).toBe(i);
    }
    expect(nextHealth(state.failures, "failed")).toEqual({ failures: 0, broken: true });
  });

  it("one good check clears the count, so scattered blips never add up", () => {
    let s = nextHealth(0, "failed");
    s = nextHealth(s.failures, "failed");
    s = nextHealth(s.failures, "ok");
    expect(s).toEqual({ failures: 0, broken: false });
    expect(nextHealth(s.failures, "failed").broken).toBe(false);
  });

  it("a temporary problem neither counts nor clears the count", () => {
    expect(nextHealth(2, "unknown")).toEqual({ failures: 2, broken: false });
  });
});

describe("isHealthCheckDue", () => {
  const now = Date.parse("2026-11-26T12:00:00Z");
  it("is due when never checked or an hour has passed", () => {
    expect(isHealthCheckDue(null, now)).toBe(true);
    expect(isHealthCheckDue(new Date(now - HEALTH_CHECK_EVERY_MS).toISOString(), now)).toBe(true);
  });
  it("is not due sooner", () => {
    expect(isHealthCheckDue(new Date(now - 10 * 60_000).toISOString(), now)).toBe(false);
  });
});
