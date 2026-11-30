"use client";
import { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { PageTitle } from "@/components/PageTitle";
import { PaymentsCard, PlansCard } from "../billing";
import { AiCard, EmailCard, TemplatesCard, UsageCard } from "../cards";
import { ConfigSection } from "../collapsible";
import { usePlatformData } from "../PlatformData";
import { SECTION_IDS, summarize, type SectionId } from "../summary";

/** Every platform setting, in collapsible sections: payment first, since customers can't pay until it's done. */
export default function PlatformConfigurationsPage() {
  const { settings, usage, bill, reload } = usePlatformData();
  const { sectionStatus } = summarize(settings, bill);
  const [open, setOpen] = useState<SectionId[]>(["payments"]);

  // A link such as /platform/configurations#email opens that section and scrolls to it.
  useEffect(() => {
    const open_ = () => {
      const h = window.location.hash.slice(1) as SectionId;
      if (!SECTION_IDS.includes(h)) return;
      setOpen((cur) => (cur.includes(h) ? cur : [...cur, h]));
      setTimeout(() => document.getElementById(`config-${h}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
    };
    open_();
    window.addEventListener("hashchange", open_);
    return () => window.removeEventListener("hashchange", open_);
  }, []);

  const toggle = (id: SectionId) => setOpen((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const props = (id: SectionId) => ({ id, status: sectionStatus[id], open: open.includes(id), onToggle: () => toggle(id) });

  return (
    <div className="compact-settings flex w-full max-w-5xl flex-col gap-4">
      <div className="top" style={{ marginBottom: 0 }}>
        <div>
          <PageTitle icon={SlidersHorizontal}>Configurations</PageTitle>
          <p>Settings for the whole application. They apply to every organization.</p>
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <ConfigSection {...props("payments")} title="Online payment" summary="Easebuzz merchant key and secret, test or live">
          <PaymentsCard payments={bill.payments} onSaved={reload} />
        </ConfigSection>
        <ConfigSection {...props("plans")} title="Plans and pricing" summary="Trial, Basic, Pro: price, credits and days">
          <PlansCard plans={bill.plans} onSaved={reload} />
        </ConfigSection>
        <ConfigSection {...props("email")} title="Platform emails" summary="Sender name and the wording of invites, welcome and alerts">
          <div className="flex flex-col gap-4">
            <EmailCard settings={settings} onSaved={reload} />
            <TemplatesCard templates={settings.templates} onSaved={reload} />
          </div>
        </ConfigSection>
        <ConfigSection {...props("ai")} title="AI for customers without their own" summary="Platform AI key and each customer's monthly allowance">
          <div className="flex flex-col gap-4">
            <AiCard settings={settings} onSaved={reload} />
            <UsageCard usage={usage} onSaved={reload} />
          </div>
        </ConfigSection>
      </div>
    </div>
  );
}
