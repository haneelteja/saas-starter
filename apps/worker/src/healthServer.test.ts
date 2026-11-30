import { describe, expect, it } from "vitest";
import { TICK_STALE_MS, tickStatus } from "./healthServer.js";

describe("tickStatus", () => {
  it("is fine shortly after a tick and stale after 15 minutes of silence", () => {
    const t0 = 1_000_000;
    expect(tickStatus(t0 + 60_000, t0)).toEqual({ ok: true, secondsSinceTick: 60 });
    expect(tickStatus(t0 + TICK_STALE_MS, t0).ok).toBe(true);
    expect(tickStatus(t0 + TICK_STALE_MS + 1000, t0).ok).toBe(false);
  });
});
