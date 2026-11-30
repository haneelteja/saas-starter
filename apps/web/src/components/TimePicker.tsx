"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const PRESETS = ["09:00", "10:00", "12:00", "14:00", "17:00", "18:00", "20:00"];

function parse(v: string): { h24: number; m: number } | null {
  const m = /^(\d{2}):(\d{2})$/.exec(v);
  return m ? { h24: Number(m[1]), m: Number(m[2]) } : null;
}
const pad = (n: number) => String(n).padStart(2, "0");
const toValue = (h24: number, m: number) => `${pad(h24)}:${pad(m)}`;

/** "10:03" -> "10:03 AM" */
export function formatTime(v: string): string {
  const p = parse(v);
  if (!p) return "Set time";
  const h12 = p.h24 % 12 === 0 ? 12 : p.h24 % 12;
  return `${h12}:${pad(p.m)} ${p.h24 < 12 ? "AM" : "PM"}`;
}

/** Arrow keys move between the buttons of one column (Tab moves between columns). */
function columnKeys(e: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : Math.min(items.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)));
  items[next]?.focus();
  e.preventDefault();
}

/**
 * Time of day as "HH:MM" (24h), picked from hour / minute / AM-PM columns,
 * with a few common presets. Minutes step by 5; an existing odd minute
 * (e.g. 10:03) is kept and shown. A plain popover: Tab moves through it,
 * arrow keys move within a column, Escape or a click outside closes it.
 */
export function TimePicker({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const p = parse(value) ?? { h24: 9, m: 0 };
  const h12 = p.h24 % 12 === 0 ? 12 : p.h24 % 12;
  const pm = p.h24 >= 12;
  const set = (next: { h12?: number; m?: number; pm?: boolean }) => {
    const hh = next.h12 ?? h12;
    const isPm = next.pm ?? pm;
    onChange(toValue((hh % 12) + (isPm ? 12 : 0), next.m ?? p.m));
  };
  const minutes = MINUTES.includes(p.m) ? MINUTES : [...MINUTES, p.m].sort((a, b) => a - b);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    // Focus the selected hour, and scroll each column to its selection.
    panelRef.current?.querySelectorAll<HTMLElement>('[aria-pressed="true"]').forEach((el) => el.scrollIntoView({ block: "nearest" }));
    panelRef.current?.querySelector<HTMLElement>('[data-col="hour"] [aria-pressed="true"]')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const cell = (on: boolean) =>
    cn(
      "h-8 w-full shrink-0 rounded-md text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      on ? "bg-primary font-semibold text-primary-foreground" : "text-foreground hover:bg-accent"
    );

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${label}: ${formatTime(value)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex h-9 min-w-[124px] items-center gap-2 rounded-lg border bg-background px-3 text-sm font-medium tabular-nums shadow-sm transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          open ? "border-primary ring-2 ring-primary/20" : "border-input",
          !parse(value) && "text-muted-foreground"
        )}
      >
        <Clock className="h-4 w-4 text-muted-foreground" />
        <span className="flex-1 text-left">{formatTime(value)}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={label}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close(true);
            }
          }}
          className="absolute left-0 top-full z-50 mt-1.5 w-[248px] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-[var(--shadow-lg)]"
        >
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
            <span className="text-lg font-semibold tabular-nums" aria-live="polite">
              {formatTime(toValue(p.h24, p.m))}
            </span>
          </div>
          <div className="grid grid-cols-[1fr_1fr_64px] gap-2">
            <div data-col="hour" className="flex max-h-48 flex-col gap-0.5 overflow-y-auto pr-1" role="group" aria-label="Hour" onKeyDown={columnKeys}>
              {HOURS.map((h) => (
                <button key={h} type="button" aria-pressed={h === h12} className={cell(h === h12)} onClick={() => set({ h12: h })}>
                  {h}
                </button>
              ))}
            </div>
            <div className="flex max-h-48 flex-col gap-0.5 overflow-y-auto pr-1" role="group" aria-label="Minute" onKeyDown={columnKeys}>
              {minutes.map((m) => (
                <button key={m} type="button" aria-pressed={m === p.m} className={cell(m === p.m)} onClick={() => set({ m })}>
                  {pad(m)}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-0.5" role="group" aria-label="AM or PM" onKeyDown={columnKeys}>
              {[false, true].map((isPm) => (
                <button key={String(isPm)} type="button" aria-pressed={isPm === pm} className={cell(isPm === pm)} onClick={() => set({ pm: isPm })}>
                  {isPm ? "PM" : "AM"}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1 border-t border-border pt-3" role="group" aria-label="Common times">
            {PRESETS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  onChange(v);
                  close(true);
                }}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  v === value ? "border-primary bg-primary/10 text-primary-ink" : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {formatTime(v)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="mt-3 h-8 w-full rounded-md bg-primary text-sm font-semibold text-primary-foreground hover:bg-[var(--brand-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            onClick={() => close(true)}
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}
