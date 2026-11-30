import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", () => ({ apiFetch: async () => undefined }));
const { billingAttention, lowBalanceThreshold } = await import("./billingAttention");

const NOW = Date.parse("2026-11-28T10:00:00Z");
const plan = { id: "p", key: "k", name: "Starter", isTrial: false, priceInr: 999, messageLimit: 1000, durationDays: 30 };
const base = { plan, balance: 800, sentInPeriod: 200, periodStart: "2026-11-01T00:00:00Z", periodEnd: "2026-12-20T00:00:00Z", unlimited: false, held: false, block: null, canManage: true, paymentsAvailable: true, plans: [], orders: [] };

describe("lowBalanceThreshold", () => {
  it("is a tenth of the plan, never under five", () => {
    expect(lowBalanceThreshold(1000)).toBe(100);
    expect(lowBalanceThreshold(20)).toBe(5);
  });
});

describe("billingAttention", () => {
  it("says nothing while everything is fine, or before billing is known", () => {
    expect(billingAttention(null, NOW)).toEqual([]);
    expect(billingAttention(base, NOW)).toEqual([]);
  });

  it("says nothing for an unlimited plan", () => {
    expect(billingAttention({ ...base, unlimited: true, balance: 0, periodEnd: "2026-11-28T12:00:00Z" }, NOW)).toEqual([]);
  });

  it("names why nothing is running", () => {
    for (const [block, title] of [
      ["held", "Usage is on hold"],
      ["expired", "Your plan has ended"],
      ["exhausted", "You've used all the credits in your plan"],
    ] as const) {
      const [item] = billingAttention({ ...base, block, balance: 0 }, NOW);
      expect(item).toMatchObject({ severity: "block", title, href: "/billing" });
    }
  });

  it("warns before it stops: few credits left, or the plan about to end", () => {
    expect(billingAttention({ ...base, balance: 60 }, NOW)[0]).toMatchObject({ severity: "warn", title: "Only 60 credits left" });
    expect(billingAttention({ ...base, balance: 1 }, NOW)[0].title).toBe("Only 1 credit left");
    expect(billingAttention({ ...base, periodEnd: "2026-11-30T09:00:00Z" }, NOW)[0].title).toBe("Your plan ends in 2 days");
    expect(billingAttention({ ...base, periodEnd: "2026-11-28T10:00:00Z" }, NOW)[0].title).toBe("Your plan ends today");
  });

  it("tells people who cannot manage the plan, without buttons or heads-ups they cannot use", () => {
    const viewer = { ...base, canManage: false };
    expect(billingAttention({ ...viewer, balance: 1, periodEnd: "2026-11-29T10:00:00Z" }, NOW)).toEqual([]);
    const [stopped] = billingAttention({ ...viewer, block: "exhausted", balance: 0 }, NOW);
    expect(stopped.detail).toContain("Ask an owner or admin");
    expect(stopped.cta).toBe("See billing");
  });

  it("gives both warnings when both apply, and only the block when usage has stopped", () => {
    expect(billingAttention({ ...base, balance: 10, periodEnd: "2026-11-29T10:00:00Z" }, NOW)).toHaveLength(2);
    expect(billingAttention({ ...base, block: "exhausted", balance: 0, periodEnd: "2026-11-29T10:00:00Z" }, NOW)).toHaveLength(1);
  });
});
