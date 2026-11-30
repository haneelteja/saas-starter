"use client";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";

/**
 * Optional features the platform administrator has switched on for this organization, by key (see ORG_FEATURES in
 * @app/core). Everything is off until it is known, and stays off if the lookup fails.
 *
 *   const features = useOrgFeatures(orgId);
 *   if (features.betaFeatures) { ... }
 */
export function useOrgFeatures(orgId: string | null | undefined): Record<string, boolean> {
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setFeatures({});
    if (!orgId) return;
    let live = true;
    apiFetch<Record<string, boolean>>(`/v1/orgs/${orgId}/features`, { notify: false })
      .then((f) => live && setFeatures(f))
      .catch(() => undefined); // fails closed: nothing optional is shown
    return () => {
      live = false;
    };
  }, [orgId]);
  return features;
}
