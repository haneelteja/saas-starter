"use client";
import { useEffect, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Building2, CheckCircle2, CreditCard, Settings2, TriangleAlert, Users } from "lucide-react";
import { useWorkspace } from "@/components/WorkspaceProvider";
import { PageTitle } from "@/components/PageTitle";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useBilling, formatDate, daysLeft } from "@/lib/useBilling";
import { billingAttention } from "@/lib/billingAttention";
import { cn } from "@/lib/utils";

/** Every block on this page is the same plain card, so the page reads as one calm surface. */
function Card({ id, title, note, children, className }: { id?: string; title?: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-20 rounded-2xl border border-border bg-card p-5 shadow-sm", className)}>
      {title && (
        <header className="mb-4 min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>
          {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
        </header>
      )}
      <ErrorBoundary name={`Dashboard.${title ?? "Card"}`}>{children}</ErrorBoundary>
    </section>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-display text-xl font-semibold tabular-nums leading-none tracking-tight text-foreground">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

/**
 * The landing page. It shows what the starter knows about the organization (the plan and what needs attention) and a
 * short getting-started list. Replace the cards below with your own product's overview.
 */
export default function DashboardPage() {
  const { project, projects, setPid } = useWorkspace();
  // An alert about one organization links here with ?org=<id>: switch to a project of that organization first.
  useEffect(() => {
    const org = new URLSearchParams(window.location.search).get("org");
    if (!org || !projects.length || project?.org_id === org) return;
    const target = projects.find((p) => p.org_id === org);
    if (target) setPid(target.id);
  }, [projects, project?.org_id, setPid]);

  const { billing } = useBilling(project?.org_id);

  // Everything waiting on the person, most urgent first. Add your own items here.
  const attention = useMemo(() => {
    const items = billingAttention(billing);
    return [...items.filter((b) => b.severity === "block"), ...items.filter((b) => b.severity === "warn")].map((b) => ({ ...b, icon: b.severity === "block" ? TriangleAlert : Settings2, tone: b.severity === "block" ? "text-rose-600 dark:text-rose-400" : "text-amber-600 dark:text-amber-400" }));
  }, [billing]);

  // An alert opens /dashboard#attention: the list is drawn after the data arrives, so scroll to it then.
  useEffect(() => {
    if (billing && window.location.hash === "#attention") document.getElementById("attention")?.scrollIntoView({ block: "start" });
  }, [billing]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="min-w-0">
        <PageTitle>Dashboard</PageTitle>
        <p className="mt-1 text-sm text-muted-foreground">{project ? `You're in ${project.name}.` : "Create a project to get started."}</p>
      </div>

      {billing && (
        <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label="Plan">
          <Kpi label="Plan" value={billing.plan?.name ?? "None"} note={billing.unlimited ? "Unlimited" : `${billing.plan?.isTrial ? "Trial" : "Paid plan"}`} />
          <Kpi label="Units left" value={billing.unlimited ? "∞" : billing.balance.toLocaleString("en-IN")} note={`${billing.sentInPeriod.toLocaleString("en-IN")} used this period`} />
          <Kpi label="Plan ends" value={formatDate(billing.periodEnd)} note={`${daysLeft(billing.periodEnd)} day${daysLeft(billing.periodEnd) === 1 ? "" : "s"} left`} />
          <Kpi label="Status" value={billing.block ? "Stopped" : "Active"} note={billing.block === "held" ? "On hold" : billing.block === "expired" ? "Plan ended" : billing.block === "exhausted" ? "Used up" : "Everything is running"} />
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-5">
        <Card id="attention" title="Needs your attention" note="Most urgent first" className="lg:col-span-3">
          {attention.length ? (
            <ul className="divide-y divide-border">
              {attention.map((a) => (
                <li key={a.key} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <a.icon className={cn("h-[18px] w-[18px] shrink-0", a.tone)} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{a.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{a.detail}</p>
                  </div>
                  <Link href={a.href} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary-ink hover:underline">
                    {a.cta}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              You&apos;re all caught up. Nothing is waiting on you.
            </p>
          )}
        </Card>

        <Card title="Get started" note="The first things to set up" className="lg:col-span-2">
          <ul className="flex flex-col gap-3 text-sm">
            {[
              { href: "/project", icon: Settings2, title: "Name your project", body: "Set its name, brand and website." },
              { href: "/organization", icon: Building2, title: "Connect an AI provider", body: "Add your own key under Organization." },
              { href: "/organization#team", icon: Users, title: "Invite your team", body: "Choose what each person can do." },
              { href: "/billing", icon: CreditCard, title: "Choose a plan", body: "Your trial includes a starter allowance." },
            ].map((s) => (
              <li key={s.href} className="flex items-start gap-3">
                <s.icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <Link href={s.href} className="font-medium text-foreground hover:underline">
                    {s.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">{s.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
