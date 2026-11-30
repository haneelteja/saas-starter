import { describe, expect, it, vi } from "vitest";
import { encryptCredentials } from "./vault.js";
import { envelopeToRow } from "./vault.js";
import { currentPeriod, fillPlaceholders, getOrgFeatures, usePlatformAiForOrg } from "./platform.js";

const KEY = Buffer.alloc(32, 9).toString("base64");

/** A tiny stand-in for the database: each table returns what the test put in it, whatever the filters. */
function fakeDb(tables: Record<string, unknown>) {
  const bump = vi.fn(async () => ({ data: 1, error: null }));
  const db = {
    from: (table: string) => {
      const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: tables[table] ?? null }) };
      return q;
    },
    rpc: bump,
  };
  return { db, bump };
}

const keyRow = () => ({ provider: "openrouter", ...envelopeToRow(encryptCredentials(JSON.stringify({ apiKey: "sk-platform" }), Buffer.from(KEY, "base64"))) });
const settings = (over: Record<string, unknown> = {}) => ({ value: { enabled: true, provider: "openrouter", model: "", defaultMonthlyCallsPerOrg: 10, ...over } });

describe("platform defaults", () => {
  it("QR linking is off when nothing has been saved", async () => {
    expect(await getOrgFeatures(fakeDb({}).db, "o1")).toEqual({});
    expect(await getOrgFeatures(fakeDb({ org_features: { flags: { betaFeatures: true } } }).db, "o1")).toEqual({ betaFeatures: true });
    expect(await getOrgFeatures(fakeDb({ org_features: { flags: { betaFeatures: false } } }).db, "o1")).toEqual({});
  });
  it("fills {{markers}} and leaves unknown ones alone", () => {
    expect(fillPlaceholders("Hi {{ name }}, join {{org}} {{other}}", { name: "Ravi", org: "Acme" })).toBe("Hi Ravi, join Acme {{other}}");
  });
});

describe("the platform's AI for an organization with none of its own", () => {
  it("is not offered when the platform has it switched off", async () => {
    const { db, bump } = fakeDb({ platform_settings: settings({ enabled: false }), platform_credentials: keyRow() });
    expect(await usePlatformAiForOrg(db, "org1", KEY)).toBeNull();
    expect(bump).not.toHaveBeenCalled();
  });

  it("is not offered when no key has been saved", async () => {
    const { db } = fakeDb({ platform_settings: settings() });
    expect(await usePlatformAiForOrg(db, "org1", KEY)).toBeNull();
  });

  it("hands out the decrypted key (and the chosen model) and counts the use", async () => {
    const { db, bump } = fakeDb({ platform_settings: settings({ model: "some/model" }), platform_credentials: keyRow(), platform_ai_usage: { calls: 3 } });
    const conn = await usePlatformAiForOrg(db, "org1", KEY);
    expect(conn).toEqual({ provider: "openrouter", credentials: { apiKey: "sk-platform", model: "some/model" }, pinnedModel: true });
    expect(bump).toHaveBeenCalledWith("bump_platform_ai_usage", { p_org_id: "org1", p_period: currentPeriod() });
  });

  it("stops once the organization has used its monthly allowance, and doesn't count the refused try", async () => {
    const { db, bump } = fakeDb({ platform_settings: settings(), platform_credentials: keyRow(), platform_ai_usage: { calls: 10 } });
    expect(await usePlatformAiForOrg(db, "org1", KEY)).toBeNull();
    expect(bump).not.toHaveBeenCalled();
  });

  it("refuses when parallel requests already used up the last allowed call", async () => {
    const { db, bump } = fakeDb({ platform_settings: settings(), platform_credentials: keyRow(), platform_ai_usage: { calls: 9 } });
    bump.mockResolvedValueOnce({ data: 11, error: null } as never);
    expect(await usePlatformAiForOrg(db, "org1", KEY)).toBeNull();
  });

  it("only fills placeholders it was given, never inherited names", () => {
    expect(fillPlaceholders("{{constructor}} {{org}}", { org: "Acme" })).toBe("{{constructor}} Acme");
  });

  it("an organization's own allowance replaces the default, up or down", async () => {
    const more = fakeDb({ platform_settings: settings(), platform_credentials: keyRow(), platform_ai_usage: { calls: 10 }, platform_org_limits: { ai_monthly_calls: 100 } });
    expect(await usePlatformAiForOrg(more.db, "org1", KEY)).not.toBeNull();
    const none = fakeDb({ platform_settings: settings(), platform_credentials: keyRow(), platform_ai_usage: { calls: 0 }, platform_org_limits: { ai_monthly_calls: 0 } });
    expect(await usePlatformAiForOrg(none.db, "org1", KEY)).toBeNull();
  });

  it("is not offered if the saved key can't be read", async () => {
    const { db } = fakeDb({ platform_settings: settings(), platform_credentials: keyRow() });
    expect(await usePlatformAiForOrg(db, "org1", Buffer.alloc(32, 1).toString("base64"))).toBeNull();
  });
});
