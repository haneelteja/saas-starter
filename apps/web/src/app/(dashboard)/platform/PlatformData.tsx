"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { usePlatform } from "@/lib/usePlatform";
import { PageTitle } from "@/components/PageTitle";
import { PageSkeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { messageOf, type Settings, type Usage } from "./cards";
import type { BillingOverview } from "./billing";

interface PlatformData {
  settings: Settings;
  usage: Usage;
  bill: BillingOverview;
  /** Loads everything again (after any change is saved). */
  reload: () => Promise<void>;
}

const Ctx = createContext<PlatformData | null>(null);

export function usePlatformData(): PlatformData {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePlatformData must be used inside the platform console");
  return v;
}

/**
 * Wraps every console page: only platform administrators get past this (the server checks again on each
 * request), and the data is loaded once and shared, so moving between Overview, Configurations and Customers
 * doesn't start over.
 */
export function PlatformDataProvider({ children }: { children: ReactNode }) {
  const platform = usePlatform();
  const [data, setData] = useState<Omit<PlatformData, "reload"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [settings, usage, bill] = await Promise.all([
        apiFetch<Settings>("/v1/platform/settings", { notify: false }),
        apiFetch<Usage>("/v1/platform/usage", { notify: false }),
        apiFetch<BillingOverview>("/v1/platform/billing", { notify: false }),
      ]);
      setData({ settings, usage, bill });
      setError(null);
    } catch (e) {
      setError(messageOf(e, "Couldn't load the console. Check your connection and try again."));
    }
  }, []);

  useEffect(() => {
    if (platform.isAdmin) void load();
  }, [platform.isAdmin, load]);

  if (!platform.loaded) return <PageSkeleton label="Loading" />;
  if (!platform.isAdmin) {
    return (
      <div className="flex flex-col gap-3">
        <PageTitle icon={ShieldCheck}>Platform console</PageTitle>
        <p className="text-sm text-muted-foreground">This page is for platform administrators.</p>
      </div>
    );
  }
  if (!data) {
    return error ? (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-destructive-ink" role="alert">
          {error}
        </p>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    ) : (
      <PageSkeleton label="Loading the platform console" />
    );
  }
  return (
    <Ctx.Provider value={{ ...data, reload: load }}>
      {error && (
        <p className="mb-3 text-sm text-destructive-ink" role="alert">
          {error}
        </p>
      )}
      {children}
    </Ctx.Provider>
  );
}
