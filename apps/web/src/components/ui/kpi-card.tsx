import * as React from "react";
import { cn } from "@/lib/utils";

// Named for the hue each one actually renders — "purple" and "rose" used to
// exist here but resolved to plain cyan (identical to "sky") and red
// (identical to "red" in all but name) respectively; the palette has no
// real purple or rose hue, so those were a naming lie, not a design choice.
const ACCENT = {
  sky: { value: "text-[var(--brand-ink)]" },
  red: { value: "text-[var(--bad-ink)]" },
  teal: { value: "text-[var(--wa-ink)]" },
  emerald: { value: "text-[var(--wa-ink)]" },
  amber: { value: "text-[var(--warn-ink)]" },
} as const;

export type KpiAccent = keyof typeof ACCENT;

export interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  accent: KpiAccent;
  className?: string;
  /** Smaller, single-row tile. */
  compact?: boolean;
  /** Makes the tile a button (e.g. a filter); `active` shows it's applied. */
  onClick?: () => void;
  active?: boolean;
}

/** Stat tile: label, value and an icon in the value's colour. Used as a clickable filter (Scheduled runs). */
export function KpiCard({ label, value, sub, icon: Icon, accent, className, compact, onClick, active }: KpiCardProps) {
  const a = ACCENT[accent];
  const body = compact ? (
    <>
      <Icon className={cn("h-4 w-4 shrink-0", a.value)} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col text-left">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
          <span className={cn("text-lg font-bold leading-none tabular-nums", a.value)}>{value}</span>
        </span>
        {sub && <span className="truncate text-xs text-muted-foreground">{sub}</span>}
      </div>
    </>
  ) : (
    <>
      <Icon className={cn("h-5 w-5 shrink-0", a.value)} aria-hidden="true" />
      <div className="min-w-0 text-left">
        <p className="text-xs font-semibold uppercase leading-none tracking-wide text-muted-foreground">{label}</p>
        <p className={cn("mt-1.5 text-2xl font-bold leading-none tabular-nums", a.value)}>{value}</p>
        {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
      </div>
    </>
  );
  const classes = cn(
    "panel flex items-center",
    compact ? "min-h-0 gap-2.5 px-3 py-2" : "min-h-[88px] gap-3 p-3",
    onClick && "cursor-pointer transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active && "bg-accent ring-2 ring-primary/40",
    className
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={!!active} className={classes}>
        {body}
      </button>
    );
  }
  return <div className={classes}>{body}</div>;
}
