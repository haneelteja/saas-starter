import { describe, expect, it, vi } from "vitest";
import { createTtlCache } from "./ttlCache.js";

const make = (opts: { disabled?: boolean } = {}) => {
  let t = 1_000;
  const c = createTtlCache({ now: () => t, disabled: () => opts.disabled === true });
  return { c, advance: (ms: number) => (t += ms) };
};

describe("the short-lived cache", () => {
  it("reuses a value until its time is up, then reads it again", async () => {
    const { c, advance } = make();
    const load = vi.fn(async () => "v");
    await c.get("k", 5_000, load);
    await c.get("k", 5_000, load);
    expect(load).toHaveBeenCalledTimes(1);
    advance(5_001);
    await c.get("k", 5_000, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("callers asking at the same moment share one read", async () => {
    const { c } = make();
    const load = vi.fn(async () => {
      await Promise.resolve();
      return 42;
    });
    const [a, b, d] = await Promise.all([c.get("k", 5_000, load), c.get("k", 5_000, load), c.get("k", 5_000, load)]);
    expect([a, b, d]).toEqual([42, 42, 42]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not keep a read that failed", async () => {
    const { c } = make();
    const load = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("ok");
    await expect(c.get("k", 5_000, load)).rejects.toThrow("down");
    await Promise.resolve();
    expect(await c.get("k", 5_000, load)).toBe("ok");
  });

  it("forgets by prefix, so whoever changes something sees it at once", async () => {
    const { c } = make();
    const load = vi.fn(async () => "v");
    await c.get("platform:a", 5_000, load);
    await c.get("platform:b", 5_000, load);
    await c.get("other:c", 5_000, load);
    c.forget("platform:");
    await c.get("platform:a", 5_000, load);
    await c.get("other:c", 5_000, load);
    expect(load).toHaveBeenCalledTimes(4); // a, b, c at first; then only platform:a again
  });

  it("is a plain pass-through when switched off (as under test) or given no time", async () => {
    const off = make({ disabled: true });
    const load = vi.fn(async () => "v");
    await off.c.get("k", 5_000, load);
    await off.c.get("k", 5_000, load);
    expect(load).toHaveBeenCalledTimes(2);
    const on = make();
    await on.c.get("z", 0, load);
    await on.c.get("z", 0, load);
    expect(load).toHaveBeenCalledTimes(4);
  });
});
