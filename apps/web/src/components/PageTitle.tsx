"use client";
import { usePathname } from "next/navigation";
import type { ComponentType, ReactNode } from "react";
import { NAV_ITEMS } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Every page's title: the page's sidebar icon, then the
 * title. The icon comes from the sidebar entry for the current path, so a
 * page and its menu item always match.
 */
export function PageTitle({ children, icon, className }: { children: ReactNode; icon?: ComponentType<{ className?: string }>; className?: string }) {
  const pathname = usePathname();
  const Icon = icon ?? NAV_ITEMS.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))?.icon;
  return (
    <h1 className={cn("flex min-w-0 items-center gap-3 font-display text-[26px] font-semibold leading-tight tracking-tight text-foreground", className)}>
      {Icon && (
        <Icon className="h-6 w-6 shrink-0 text-[var(--brand-ink)]" aria-hidden="true" />
      )}
      <span className="min-w-0">{children}</span>
    </h1>
  );
}
