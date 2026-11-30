import { cn } from "./utils";

/**
 * Shared tab styles, so every tab in the app looks and behaves the same.
 *
 * Underline tabs switch between sections of a page or dialog: the active
 * tab is bold, brand-coloured, sits on a white "lifted" surface and has a
 * thick underline; inactive tabs are grey and highlight on hover.
 *
 * Segmented tabs are a compact toggle between a few views (a pill track):
 * the active segment is solid brand with white text.
 */

export const tabListClass = "flex flex-wrap items-end gap-1 border-b-2 border-border";

export function tabClass(active: boolean, tone?: "email" | "whatsapp"): string {
  const activeTone =
    tone === "email"
      ? "border-sky-600 text-sky-800 dark:text-sky-300"
      : tone === "whatsapp"
        ? "border-teal-600 text-teal-800 dark:text-teal-300"
        : "border-primary text-primary-ink";
  return cn(
    "-mb-[2px] inline-flex h-10 items-center gap-2 rounded-t-lg border-b-[3px] px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? cn("bg-card font-semibold shadow-[0_-1px_0_0_var(--line)_inset]", activeTone) : "border-transparent font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
  );
}

/** The count bubble inside a tab. */
export function tabCountClass(active: boolean): string {
  return cn(
    "rounded-full px-1.5 py-px text-xs font-semibold tabular-nums",
    active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground ring-1 ring-border"
  );
}

export const segmentTrackClass = "inline-flex flex-wrap gap-1 rounded-lg border border-border bg-subtle p-1";

export function segmentClass(active: boolean): string {
  return cn(
    "inline-flex h-8 items-center justify-center gap-2 rounded-md px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "bg-primary font-semibold text-primary-foreground shadow-sm" : "font-medium text-muted-foreground hover:bg-background hover:text-foreground"
  );
}
