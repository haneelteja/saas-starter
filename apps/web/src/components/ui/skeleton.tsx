import { cn } from "@/lib/utils";

/** A placeholder block shaped like the content that's loading. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-[var(--hover)] motion-reduce:animate-none", className)} />;
}

/** Table-shaped loading state: a header row and `rows` body rows. */
export function TableSkeleton({ rows = 8, cols = 5, label = "Loading" }: { rows?: number; cols?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <span className="sr-only">{label}…</span>
      <div className="flex gap-4 border-b border-border bg-subtle px-4 py-3">
        {Array.from({ length: cols }, (_, i) => (
          <Skeleton key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex gap-4 border-b border-border px-4 py-3.5 last:border-0">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className={cn("h-3.5 flex-1", c === 0 && "max-w-[180px]")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Whole-page loading state: a title, a row of cards and a table. */
export function PageSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-5">
      <span className="sr-only">{label}…</span>
      <div className="flex items-center gap-3 border-b border-line-strong pb-4">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3 w-72" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-xl" />
        ))}
      </div>
      <TableSkeleton rows={6} />
    </div>
  );
}
