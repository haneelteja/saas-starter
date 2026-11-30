import type { Settings } from "./cards";
import type { BillingOverview } from "./billing";
import type { SetupItem, Stat } from "./overview";

export type SectionId = "payments" | "plans" | "email" | "ai";
export const SECTION_IDS: SectionId[] = ["payments", "plans", "email", "ai"];

export interface Summary {
  aiReady: boolean;
  paymentsLabel: string;
  /** How many things a working platform still needs. */
  toSetUp: number;
  stats: Stat[];
  items: SetupItem[];
  sectionStatus: Record<SectionId, { label: string; tone: "good" | "warn" | "off" }>;
}

/** The headline numbers, the setup checklist and each section's status, worked out once for every console page. */
export function summarize(settings: Settings, bill: BillingOverview): Summary {
  const aiReady = settings.ai.enabled && settings.ai.keySet;
  const live = bill.payments.ready && bill.payments.env === "prod";
  const paymentsLabel = bill.payments.ready ? (bill.payments.env === "prod" ? "Live" : "Test mode") : bill.payments.keySet ? "Off" : "Not set up";
  const toSetUp = [!bill.payments.keySet, !bill.payments.ready, !settings.email.deliveryConfigured].filter(Boolean).length;
  const onTrial = bill.customers.filter((c) => c.planIsTrial).length;
  const withFeatures = bill.customers.filter((c) => Object.values(c.features).some(Boolean)).length;

  return {
    aiReady,
    paymentsLabel,
    toSetUp,
    stats: [
      { label: "Organizations", value: String(bill.customers.length) },
      { label: "On the free Trial", value: String(onTrial) },
      { label: "On a paid plan", value: String(bill.customers.length - onTrial) },
      { label: "On hold", value: String(bill.customers.filter((c) => c.block).length), note: "out of units, plan ended, or paused" },
      { label: "Units used", value: bill.customers.reduce((n, c) => n + c.sentInPeriod, 0).toLocaleString("en-IN"), note: "this plan period" },
    ],
    items: [
      { label: "Payment keys (Easebuzz)", status: bill.payments.keySet ? "Saved" : "Not saved yet. Customers can't pay until they are.", tone: bill.payments.keySet ? "good" : "warn", required: true, tab: "payments" },
      {
        label: "Online payment",
        status: bill.payments.ready ? (live ? "On, taking real payments" : "On, but in Test mode: switch to Live for real customers") : "Off",
        tone: live ? "good" : "warn",
        required: true,
        tab: "payments",
      },
      { label: "Platform emails", status: settings.email.deliveryConfigured ? "Sending is set up" : "Not set up: invites and alerts can't be sent", tone: settings.email.deliveryConfigured ? "good" : "warn", required: true, tab: "email" },
      { label: "AI for customers without their own", status: aiReady ? "Ready" : settings.ai.enabled ? "Switched on but no key saved" : "Off", tone: aiReady ? "good" : settings.ai.enabled ? "warn" : "off", required: false, tab: "ai" },
      { label: "Optional features", status: withFeatures === 0 ? "Off for every customer. Switch them on per customer." : `On for ${withFeatures} of ${bill.customers.length} customer${bill.customers.length === 1 ? "" : "s"}`, tone: withFeatures === 0 ? "off" : "good", required: false, tab: "customers" },
    ],
    sectionStatus: {
      payments: { label: paymentsLabel, tone: live ? "good" : "warn" },
      plans: { label: `${bill.plans.filter((p) => p.active).length} offered`, tone: "off" },
      email: { label: settings.email.deliveryConfigured ? "Set up" : "Not set up", tone: settings.email.deliveryConfigured ? "good" : "warn" },
      ai: { label: aiReady ? "Ready" : settings.ai.enabled ? "Needs a key" : "Off", tone: aiReady ? "good" : "off" },
    },
  };
}
