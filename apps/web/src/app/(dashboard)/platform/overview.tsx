"use client";
import { ArrowRight, CheckCircle2, CircleDashed, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface SetupItem {
  label: string;
  /** What state it is in, in plain words. */
  status: string;
  tone: "good" | "warn" | "off";
  /** Needed for the product to work, versus something you can leave off. */
  required: boolean;
  /** The console section where it is changed. */
  tab: string;
}

export interface Stat {
  label: string;
  value: string;
  note?: string;
}

const ICON = { good: CheckCircle2, warn: TriangleAlert, off: CircleDashed } as const;
const COLOUR = { good: "text-emerald-600", warn: "text-[var(--warn-ink)]", off: "text-muted-foreground" } as const;

/** The first thing a platform admin sees: how the platform is doing, and what still needs setting up. */
export function OverviewCard({ stats, items, onOpen }: { stats: Stat[]; items: SetupItem[]; onOpen: (tab: string) => void }) {
  const todo = items.filter((i) => i.required && i.tone !== "good").length;
  return (
    <>
      <section className="panel">
        <div className="section-head">
          <h2>Right now</h2>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {stats.map((s) => (
            <div key={s.label}>
              <dt className="text-xs text-muted-foreground">{s.label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{s.value}</dd>
              {s.note && <div className="text-xs text-muted-foreground">{s.note}</div>}
            </div>
          ))}
        </dl>
      </section>

      <section className="panel">
        <div className="section-head">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2>Setup</h2>
            <span className="text-xs text-muted-foreground">{todo === 0 ? "Everything needed is set up" : `${todo} thing${todo === 1 ? "" : "s"} still to set up`}</span>
          </div>
        </div>
        <ul className="divide-y divide-border">
          {items.map((i) => {
            const Icon = ICON[i.tone];
            return (
              <li key={i.label} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Icon className={cn("h-4 w-4 shrink-0", COLOUR[i.tone])} aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium">
                      {i.label}
                      {!i.required && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Optional</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">{i.status}</div>
                  </div>
                </div>
                <Button size="sm" variant={i.tone === "good" ? "ghost" : "outline"} onClick={() => onOpen(i.tab)}>
                  {i.tone === "good" ? "Open" : "Set up"}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
