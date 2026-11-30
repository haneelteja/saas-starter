import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface Stat {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  /** Colour the number only when it needs attention. */
  tone?: "default" | "attention";
}

/**
 * A row of headline numbers in one panel, separated by dividers (not a grid
 * of identical cards). Two per row on phones, three on tablets, one row on
 * wide screens. Each item draws its own right and bottom rule; the inner
 * row is pulled 1px past the clipped edge so the outermost rules never show
 * and never double up with the frame.
 */
export function StatStrip({ stats, className, bare }: { stats: Stat[]; className?: string; /** Inside another panel: no outer box. */ bare?: boolean }) {
  return (
    <div className={cn("overflow-hidden", bare ? "border-t border-border" : "rounded-[var(--r-m)] border border-border bg-card", className)}>
      <dl className="-mb-px -mr-px flex flex-wrap">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0 grow basis-1/2 border-b border-r border-border px-4 py-3 sm:basis-1/3 xl:basis-0">
            <dt className="text-sm text-muted-foreground">{s.label}</dt>
            <dd className={cn("mt-0.5 font-display text-[28px] font-semibold leading-tight tabular-nums", s.tone === "attention" ? "text-[var(--warn-ink)]" : "text-foreground")}>{s.value}</dd>
            {s.sub && <dd className="truncate text-sm text-muted-foreground">{s.sub}</dd>}
          </div>
        ))}
      </dl>
    </div>
  );
}
