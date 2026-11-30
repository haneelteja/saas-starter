"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Search } from "lucide-react";
import { NAV_ITEMS, PLATFORM_NAV_ITEMS } from "@/lib/nav";
import { usePlatform } from "@/lib/usePlatform";
import { cn } from "@/lib/utils";

type Result = { key: string; group: "Pages"; label: string; hint?: string; icon: React.ComponentType<{ className?: string }>; run: () => void };

/** Global search (Ctrl/Cmd + K): jump to a page. Add your own result groups (records, documents...) in `results` below. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const platformAdmin = usePlatform().isAdmin;
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k" || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      // Leave text editing alone (Ctrl+K edits text on a Mac), and don't
      // stack on top of another open dialog.
      if (!open && (t?.isContentEditable || t?.tagName === "TEXTAREA")) return;
      if (!open && document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      onOpenChange(!open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);

  const results = useMemo((): Result[] => {
    const term = q.trim().toLowerCase();
    const go = (href: string) => () => {
      onOpenChange(false);
      router.push(href);
    };
    const pages: Result[] = (platformAdmin ? [...NAV_ITEMS, ...PLATFORM_NAV_ITEMS] : NAV_ITEMS).filter((n) => !term || `${n.label} ${n.sublabel ?? ""}`.toLowerCase().includes(term)).map((n) => ({ key: `p-${n.href}`, group: "Pages", label: n.sublabel ? `${n.label} (${n.sublabel})` : n.label, icon: n.icon, run: go(n.href) }));
    return pages;
  }, [q, router, onOpenChange, platformAdmin]);

  useEffect(() => {
    setActive(0);
  }, [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      results[active]?.run();
    }
  };

  let lastGroup = "";
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-[var(--shadow-lg)]"
          onKeyDown={onKeyDown}
        >
          <DialogPrimitive.Title className="sr-only">Search</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Find a page. Use the arrow keys and Enter.</DialogPrimitive.Description>
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search pages…"
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              role="combobox"
              aria-label="Search pages"
              aria-autocomplete="list"
              aria-expanded={results.length > 0}
              aria-controls="cmdk-list"
              aria-activedescendant={results[active] ? `cmdk-${results[active].key}` : undefined}
            />
            <kbd className="hidden rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground sm:inline">Esc</kbd>
          </div>
          {results.length === 0 && (
            <p className="px-5 py-6 text-center text-sm text-muted-foreground" role="status">
              Nothing matches &ldquo;{q}&rdquo;. Try a lead&apos;s name, email or phone, or a page name.
            </p>
          )}
          <ul id="cmdk-list" ref={listRef} role="listbox" aria-label="Results" className={cn("max-h-[50vh] overflow-y-auto p-2", results.length === 0 && "hidden")}>
            {results.map((r, i) => {
              const heading = r.group !== lastGroup ? r.group : null;
              lastGroup = r.group;
              const Icon = r.icon;
              return (
                <li key={r.key} role="presentation">
                  {heading && (
                    <p aria-hidden="true" className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {heading}
                    </p>
                  )}
                  <div
                    id={`cmdk-${r.key}`}
                    role="option"
                    aria-selected={i === active}
                    data-index={i}
                    onMouseMove={() => setActive(i)}
                    onClick={r.run}
                    className={cn("flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm", i === active ? "bg-accent text-foreground" : "text-foreground")}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    <span className="sr-only">{r.group === "Pages" ? "page" : r.group === "Leads" ? "lead" : "template"}</span>
                    {r.hint && <span className="truncate text-xs text-muted-foreground">{r.hint}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
