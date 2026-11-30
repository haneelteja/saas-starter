"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";

export interface PlatformState {
  loaded: boolean;
  /** Whether the signed-in person is a platform administrator (the server checks this again on every console request). */
  isAdmin: boolean;
}

const OFF: PlatformState = { loaded: false, isAdmin: false };

// One lookup per page load, shared by everything that asks; the console clears it after a change.
let cached: Promise<PlatformState> | null = null;

function load(): Promise<PlatformState> {
  if (cached) return cached;
  let failed = false;
  const fail = <T,>(v: T) => () => {
    failed = true;
    return v;
  };
  const p: Promise<PlatformState> = apiFetch<{ isPlatformAdmin: boolean }>("/v1/platform/me", { notify: false })
    .catch(fail({ isPlatformAdmin: false }))
    .then((me) => {
      // A failed lookup shows as "not an admin" for now but isn't remembered, so the next page tries again.
      if (failed && cached === p) cached = null;
      return { loaded: true, isAdmin: me.isPlatformAdmin === true };
    });
  cached = p;
  return p;
}

export function resetPlatformCache(): void {
  cached = null;
}

/** Platform-level switches for the current person. Fails closed: if the lookup fails, nothing optional is shown. */
export function usePlatform(): PlatformState & { reload: () => void } {
  const [state, setState] = useState<PlatformState>(OFF);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void load().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [tick]);
  const reload = useCallback(() => {
    resetPlatformCache();
    setTick((t) => t + 1);
  }, []);
  return { ...state, reload };
}
