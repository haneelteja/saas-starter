"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";

export type SendingBlock = "held" | "expired" | "exhausted";

export interface PlanInfo {
  id: string;
  key: string;
  name: string;
  isTrial: boolean;
  priceInr: number;
  messageLimit: number;
  durationDays: number;
}

export interface BillingInfo {
  plan: PlanInfo | null;
  balance: number;
  sentInPeriod: number;
  periodStart: string;
  periodEnd: string;
  unlimited: boolean;
  held: boolean;
  /** Why nothing is running right now, or null when usage is fine. */
  block: SendingBlock | null;
  canManage: boolean;
  paymentsAvailable: boolean;
  plans: PlanInfo[];
  orders: { txnid: string; status: string; amountInr: number; planName: string; createdAt: string; paidAt: string | null }[];
}

const CHANGED = "app:billing-changed";

/** Tells every part of the app showing the plan (the banner, the Billing page) to look again. */
export function notifyBillingChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
}

/**
 * The organization's plan and what's left of it. Null until loaded, or when it can't be read (then `failed` is
 * true and nothing optional is shown). Refreshes itself every minute, and at once when something changes it.
 */
export function useBilling(orgId: string | null | undefined): { billing: BillingInfo | null; failed: boolean; reload: () => Promise<void> } {
  const [billing, setBilling] = useState<BillingInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    if (!orgId) return;
    try {
      setBilling(await apiFetch<BillingInfo>(`/v1/orgs/${orgId}/billing`, { notify: false }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [orgId]);
  useEffect(() => {
    setBilling(null);
    setFailed(false);
    void reload();
    const timer = setInterval(() => void reload(), 60_000);
    const onChange = () => void reload();
    window.addEventListener(CHANGED, onChange);
    return () => {
      clearInterval(timer);
      window.removeEventListener(CHANGED, onChange);
    };
  }, [reload]);
  return { billing, failed, reload };
}

export const formatInr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Whole days from now, never below zero. */
export function daysLeft(iso: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 86_400_000));
}

/** One sentence on why sending stopped, for banners. */
export function blockMessage(block: SendingBlock): string {
  if (block === "expired") return "Your plan period has ended, so usage is on hold.";
  if (block === "exhausted") return "You've used all the credits in your plan, so usage is on hold.";
  return "Usage is on hold until you resume it.";
}
