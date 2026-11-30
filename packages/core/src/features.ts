/**
 * Optional features the platform administrator switches on per customer (organization), in the platform console under
 * Customers. Everything is off until switched on. Add a line here for each feature you want to gate, then check it
 * where the feature is used: on the server with `getOrgFeatures(db, orgId)`, in the browser with `useOrgFeatures(orgId)`.
 */
export const ORG_FEATURES = [
  { key: "betaFeatures", label: "Beta features", description: "Early access to features that are still being tested. An example flag: replace it with your own." },
] as const;

export type OrgFeatureKey = (typeof ORG_FEATURES)[number]["key"];

export const ORG_FEATURE_KEYS: readonly string[] = ORG_FEATURES.map((f) => f.key);

export function isOrgFeatureKey(key: string): key is OrgFeatureKey {
  return ORG_FEATURE_KEYS.includes(key);
}

/** Every known feature with its value: anything not stored is off. */
export function featureMap(stored: Record<string, unknown> | null | undefined): Record<OrgFeatureKey, boolean> {
  return Object.fromEntries(ORG_FEATURES.map((f) => [f.key, stored?.[f.key] === true])) as Record<OrgFeatureKey, boolean>;
}
