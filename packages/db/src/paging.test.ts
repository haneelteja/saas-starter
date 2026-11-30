import { describe, expect, it } from "vitest";
import { selectAll } from "./paging";

const table = Array.from({ length: 2345 }, (_, i) => ({ id: i }));
const fake = (calls: [number, number][]) => (from: number, to: number) => {
  calls.push([from, to]);
  return Promise.resolve({ data: table.slice(from, Math.min(to + 1, from + 1000)), error: null });
};

describe("selectAll", () => {
  it("reads past the 1,000-row cap, page by page", async () => {
    const calls: [number, number][] = [];
    const rows = await selectAll<{ id: number }>(fake(calls));
    expect(rows).toHaveLength(2345);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it("stops at max", async () => {
    const rows = await selectAll<{ id: number }>(fake([]), { max: 1500 });
    expect(rows).toHaveLength(1500);
  });
  it("throws a query error", async () => {
    await expect(selectAll(() => Promise.resolve({ data: null, error: new Error("boom") }))).rejects.toThrow("boom");
  });
});
