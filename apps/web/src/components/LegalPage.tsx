import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/LogoMark";
import { APP_NAME } from "@/lib/appInfo";

/** Public, readable layout for the privacy policy and terms (no sign-in needed). */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas px-4 py-10">
      <article className="mx-auto max-w-2xl rounded-2xl border border-border bg-card px-6 py-8 shadow-[var(--shadow-md)] sm:px-10 sm:py-10">
        <Link href="/login" className="mb-8 inline-flex items-center gap-2 font-display text-lg font-bold text-foreground">
          <span className="inline-flex rounded-lg bg-[var(--side)] p-1.5">
            <LogoMark size={20} />
          </span>
          {APP_NAME}
        </Link>
        <h1 className="font-display text-3xl font-bold tracking-tight text-foreground">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Last updated {updated}</p>
        <div className="legal mt-8 max-w-[60ch]">{children}</div>
        <footer className="mt-10 flex gap-4 border-t border-border pt-5 text-sm text-muted-foreground">
          <Link href="/privacy" className="hover:text-foreground">
            Privacy policy
          </Link>
          <Link href="/terms" className="hover:text-foreground">
            Terms of service
          </Link>
          <Link href="/login" className="ml-auto hover:text-foreground">
            Sign in
          </Link>
        </footer>
      </article>
    </div>
  );
}
