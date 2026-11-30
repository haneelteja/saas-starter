"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

export const PAGE_SIZES = [10, 20, 50, 100, 200];

export interface Pagination<T> {
  /** The rows to show on the current page. */
  pageItems: T[];
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  setPage: (p: number | ((cur: number) => number)) => void;
  setPageSize: (n: number) => void;
}

/**
 * Splits a list into pages. The page goes back to the first whenever `resetKey` changes (a new search or filter),
 * and is kept within range when the list shrinks (rows deleted, a filter narrowed).
 */
export function usePagination<T>(items: T[], opts: { initialSize?: number; resetKey?: unknown } = {}): Pagination<T> {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(opts.initialSize ?? 20);
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, pageCount);
  useEffect(() => {
    setPage(1);
  }, [opts.resetKey, pageSize]);
  const pageItems = useMemo(() => items.slice((current - 1) * pageSize, current * pageSize), [items, current, pageSize]);
  return { pageItems, page: current, pageCount, pageSize, total, setPage, setPageSize };
}

/**
 * The page controls under a table: which rows are showing, how many per page, previous and next.
 * It stays out of the way (renders nothing) while everything fits on the smallest page size.
 */
export function TablePagination<T>({ p, label = "rows" }: { p: Pagination<T>; label?: string }) {
  if (p.total <= PAGE_SIZES[0]) return null;
  const from = (p.page - 1) * p.pageSize + 1;
  const to = Math.min(p.page * p.pageSize, p.total);
  return (
    <nav className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm" aria-label={`Pages of ${label}`}>
      <span className="text-muted-foreground">
        Showing <span className="tabular-nums text-foreground">{from}–{to}</span> of <span className="tabular-nums text-foreground">{p.total}</span> {label}
      </span>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-muted-foreground">
          <span className="hidden sm:inline">Per page</span>
          <Select value={String(p.pageSize)} onChange={(e) => p.setPageSize(Number(e.target.value))} className="w-auto" aria-label={`${label} per page`}>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </label>
        <Button variant="outline" size="sm" className="rounded-full" onClick={() => p.setPage((c) => Math.max(1, c - 1))} disabled={p.page <= 1}>
          Previous
        </Button>
        <span className="tabular-nums text-muted-foreground" aria-live="polite">
          Page {p.page} of {p.pageCount}
        </span>
        <Button variant="outline" size="sm" className="rounded-full" onClick={() => p.setPage((c) => Math.min(p.pageCount, c + 1))} disabled={p.page >= p.pageCount}>
          Next
        </Button>
      </div>
    </nav>
  );
}

/**
 * Pages a table's rows where a hook can't be added (inside a render function, or beside other conditional
 * markup): `<Paged items={rows} label="members">{(rowsOnThisPage) => <Table>…</Table>}</Paged>`.
 */
export function Paged<T>({ items, label, initialSize = 20, resetKey, children }: { items: T[]; label?: string; initialSize?: number; resetKey?: unknown; children: (rows: T[]) => ReactNode }) {
  const p = usePagination(items, { initialSize, resetKey });
  return (
    <>
      {children(p.pageItems)}
      <TablePagination p={p} label={label} />
    </>
  );
}
