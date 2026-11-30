import { blockMessage, daysLeft, formatDate, type BillingInfo } from "@/lib/useBilling";

export interface BillingAttentionItem {
  key: string;
  /** "block": nothing is running. "warn": it will stop soon. */
  severity: "block" | "warn";
  title: string;
  detail: string;
  href: string;
  cta: string;
}

/** Credits left at which a heads-up starts: a tenth of the plan, but never fewer than 5. */
export function lowBalanceThreshold(messageLimit: number): number {
  return Math.max(5, Math.ceil(messageLimit * 0.1));
}

/**
 * What the plan means for the person today: usage stopped (held, ended, used up) or about to stop (few messages
 * left, plan about to end). Nothing for an unlimited plan, and nothing while everything is fine.
 */
export function billingAttention(billing: BillingInfo | null, now = Date.now()): BillingAttentionItem[] {
  if (!billing) return [];
  if (billing.block) {
    const title = billing.block === "held" ? "Usage is on hold" : billing.block === "expired" ? "Your plan has ended" : "You've used all the credits in your plan";
    const who = billing.canManage ? "" : " Ask an owner or admin of your organization.";
    return [
      {
        key: `billing-${billing.block}`,
        severity: "block",
        title,
        detail: `${blockMessage(billing.block)} Anything waiting continues once it resumes.${who}`,
        href: "/billing",
        cta: billing.canManage && billing.block !== "held" ? "Choose a plan" : "See billing",
      },
    ];
  }
  // Heads-ups are for the people who can act on them.
  if (billing.unlimited || !billing.canManage) return [];
  const out: BillingAttentionItem[] = [];
  const limit = billing.plan?.messageLimit ?? 0;
  if (limit > 0 && billing.balance <= lowBalanceThreshold(limit)) {
    out.push({
      key: "billing-low",
      severity: "warn",
      title: `Only ${billing.balance.toLocaleString("en-IN")} credit${billing.balance === 1 ? "" : "s"} left`,
      detail: "Usage stops when they run out. Add a plan to keep going.",
      href: "/billing",
      cta: "Choose a plan",
    });
  }
  const days = daysLeft(billing.periodEnd, now);
  if (billing.plan && days <= 3) {
    out.push({
      key: "billing-ending",
      severity: "warn",
      title: days === 0 ? "Your plan ends today" : `Your plan ends in ${days} day${days === 1 ? "" : "s"}`,
      detail: `Usage stops on ${formatDate(billing.periodEnd)} unless you renew.`,
      href: "/billing",
      cta: "Renew",
    });
  }
  return out;
}
