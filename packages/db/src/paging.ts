/**
 * Reads every row of a query, a page at a time. The Supabase API returns at
 * most 1,000 rows per request (max_rows), so a plain `.select()` on a
 * table that can be larger silently stops at 1,000. `build(from, to)` must
 * apply `.range(from, to)` to a query with a stable `.order()` (e.g. by id)
 * so pages neither overlap nor skip rows.
 */
export async function selectAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  opts: { pageSize?: number; max?: number } = {}
): Promise<T[]> {
  const pageSize = opts.pageSize ?? 1000;
  const max = opts.max ?? Number.POSITIVE_INFINITY;
  const out: T[] = [];
  for (let from = 0; from < max; from += pageSize) {
    const to = Math.min(from + pageSize, max) - 1;
    const { data, error } = await build(from, to);
    if (error) throw error;
    const rows = (data as T[] | null) ?? [];
    out.push(...rows);
    if (rows.length < to - from + 1) break;
  }
  return out;
}
