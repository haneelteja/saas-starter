/**
 * A small in-process cache with a time limit, for values that are read constantly and change rarely (platform
 * settings, an organization's plan status). It exists to cut repeat database reads, nothing more:
 *  - a value is reused for at most `ttlMs`, so another instance (or a change made elsewhere) shows up within that time;
 *  - the process that makes a change calls `forget` so it sees its own change at once;
 *  - callers asking at the same moment share one load;
 *  - a failed load is not kept.
 * Nothing sensitive goes beyond this process's memory. It is switched off under test, so tests see every change.
 */
export interface TtlCache {
  get<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T>;
  /** Forgets every key that starts with the prefix. */
  forget(prefix: string): void;
}

export function createTtlCache(opts: { disabled?: () => boolean; now?: () => number; maxEntries?: number } = {}): TtlCache {
  const store = new Map<string, { value: Promise<unknown>; expires: number }>();
  const now = opts.now ?? Date.now;
  const max = opts.maxEntries ?? 1000;
  return {
    get<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
      if (ttlMs <= 0 || opts.disabled?.()) return load();
      const t = now();
      const hit = store.get(key);
      if (hit && hit.expires > t) return hit.value as Promise<T>;
      if (store.size >= max) for (const [k, v] of store) if (v.expires <= t) store.delete(k);
      if (store.size >= max) store.clear(); // many distinct keys at once: start over rather than grow
      const value = load();
      store.set(key, { value, expires: t + ttlMs });
      value.catch(() => {
        if (store.get(key)?.value === value) store.delete(key);
      });
      return value;
    },
    forget(prefix: string): void {
      for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
    },
  };
}

const underTest = () => process.env.VITEST !== undefined || process.env.NODE_ENV === "test";

/** The process-wide cache the helpers in this package use. */
export const cache = createTtlCache({ disabled: underTest });
