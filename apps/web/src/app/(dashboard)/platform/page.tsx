"use client";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { PageTitle } from "@/components/PageTitle";
import { OverviewCard } from "./overview";
import { usePlatformData } from "./PlatformData";
import { summarize } from "./summary";

/** The platform console's first page: how the platform is doing, and what still needs setting up. */
export default function PlatformOverviewPage() {
  const router = useRouter();
  const { settings, bill } = usePlatformData();
  const { stats, items } = summarize(settings, bill);
  return (
    <div className="compact-settings flex w-full max-w-5xl flex-col gap-4">
      <div className="top" style={{ marginBottom: 0 }}>
        <div>
          <PageTitle icon={ShieldCheck}>Overview</PageTitle>
          <p>How the platform is doing, and what still needs setting up.</p>
        </div>
      </div>
      <OverviewCard stats={stats} items={items} onOpen={(section) => router.push(section === "customers" ? "/platform/customers" : `/platform/configurations#${section}`)} />
    </div>
  );
}
