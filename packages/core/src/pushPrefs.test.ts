import { describe, expect, it } from "vitest";
import { DEFAULT_PUSH_PREFS, prefsFromRow, wantsAlert } from "./pushPrefs";

describe("prefsFromRow", () => {
  it("gives the defaults when the person never chose", () => {
    expect(prefsFromRow(null)).toEqual(DEFAULT_PUSH_PREFS);
    expect(prefsFromRow(undefined)).toEqual(DEFAULT_PUSH_PREFS);
  });

  it("reads a stored row and fills anything missing", () => {
    expect(prefsFromRow({ updates: false, hide_details: true, muted_project_ids: ["p1"] })).toEqual({ updates: false, attention: true, hideDetails: true, mutedProjectIds: ["p1"] });
  });

  it("never shares the defaults' list between people", () => {
    const a = prefsFromRow(null);
    a.mutedProjectIds.push("x");
    expect(prefsFromRow(null).mutedProjectIds).toEqual([]);
  });
});

describe("wantsAlert", () => {
  it("follows the switch for each kind of alert", () => {
    expect(wantsAlert({ ...DEFAULT_PUSH_PREFS, updates: false }, "updates", "p1")).toBe(false);
    expect(wantsAlert({ ...DEFAULT_PUSH_PREFS, attention: false }, "attention", "")).toBe(false);
    expect(wantsAlert(DEFAULT_PUSH_PREFS, "updates", "p1")).toBe(true);
  });

  it("a muted project is quiet for updates, but never hides a usage problem for the whole organization", () => {
    const prefs = { ...DEFAULT_PUSH_PREFS, mutedProjectIds: ["p1"] };
    expect(wantsAlert(prefs, "updates", "p1")).toBe(false);
    expect(wantsAlert(prefs, "updates", "p2")).toBe(true);
    expect(wantsAlert(prefs, "attention", "p1")).toBe(true);
  });
});
