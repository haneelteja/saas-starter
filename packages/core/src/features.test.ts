import { describe, expect, it } from "vitest";
import { featureMap, isOrgFeatureKey, ORG_FEATURES } from "./features";

describe("organization features", () => {
  it("are all off unless stored as on", () => {
    expect(featureMap(null)).toEqual({ betaFeatures: false });
    expect(featureMap({ betaFeatures: true })).toEqual({ betaFeatures: true });
    expect(featureMap({ betaFeatures: "yes", unknown: true })).toEqual({ betaFeatures: false });
  });

  it("only accepts keys that are listed", () => {
    expect(isOrgFeatureKey(ORG_FEATURES[0].key)).toBe(true);
    expect(isOrgFeatureKey("nope")).toBe(false);
  });
});
