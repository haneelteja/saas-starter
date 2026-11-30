"use client";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * One collapsible group of settings. The body stays mounted while closed (just hidden), so something half-typed
 * isn't lost when the header is closed and opened again. The settings cards inside bring their own panel and
 * title; both are flattened here so a section doesn't show a box inside a box with the title twice.
 */
export function ConfigSection({
  id,
  title,
  summary,
  status,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  /** One line shown beside the title while closed. */
  summary: string;
  status?: { label: string; tone: "good" | "warn" | "off" };
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section id={`config-${id}`} className="scroll-mt-4 rounded-lg border border-border bg-card">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`config-body-${id}`}
          onClick={onToggle}
          className="flex w-full items-center gap-2 rounded-lg px-3.5 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90")} aria-hidden="true" />
          <span className="text-sm font-semibold text-foreground">{title}</span>
          <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:block">{summary}</span>
          <span className="flex-1 sm:hidden" />
          {status && <Badge variant={status.tone === "good" ? "success" : "outline"}>{status.label}</Badge>}
        </button>
      </h3>
      <div
        id={`config-body-${id}`}
        hidden={!open}
        className="border-t border-border px-3.5 py-3 [&_.panel]:border-0 [&_.panel]:bg-transparent [&_.panel]:p-0 [&_.panel]:shadow-none [&_.section-head]:m-0 [&_.section-head]:mb-2 [&_.section-head]:border-0 [&_.section-head]:bg-transparent [&_.section-head]:p-0 [&_.section-head_h2]:hidden"
      >
        {children}
      </div>
    </section>
  );
}
