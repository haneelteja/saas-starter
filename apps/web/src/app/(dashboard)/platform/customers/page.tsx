"use client";
import { Building2 } from "lucide-react";
import { PageTitle } from "@/components/PageTitle";
import { CustomersCard } from "../billing";
import { usePlatformData } from "../PlatformData";

/** Each customer organization's plan and credits left, and a way to adjust them by hand. */
export default function PlatformCustomersPage() {
  const { bill, reload } = usePlatformData();
  return (
    <div className="compact-settings flex w-full max-w-5xl flex-col gap-4">
      <div className="top" style={{ marginBottom: 0 }}>
        <div>
          <PageTitle icon={Building2}>Customers</PageTitle>
          <p>Every organization&apos;s plan, what it has left and what it has sent.</p>
        </div>
      </div>
      <CustomersCard data={bill} onSaved={reload} />
    </div>
  );
}
