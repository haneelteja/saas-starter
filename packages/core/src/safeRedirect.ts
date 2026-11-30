/**
 * Validates a post-login `next` redirect target (P2 #12): it must be a
 * same-origin *path*. Rejects anything a browser would resolve to another
 * origin — absolute URLs, protocol-relative `//host`, the backslash variants
 * browsers normalise to `//` (`/\host`, `\\host`), and control characters
 * (which some parsers strip, turning `/\t/host` into `//host`).
 */
export function safeNextPath(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/")) return fallback;
  if (raw.startsWith("//") || raw.includes("\\")) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  try {
    const probe = new URL(raw, "https://origin.invalid");
    if (probe.origin !== "https://origin.invalid") return fallback;
  } catch {
    return fallback;
  }
  return raw;
}

/** Builds the absolute redirect URL for `next` on `origin`, re-asserting
 * the result stays on that origin. */
export function sameOriginRedirect(origin: string, rawNext: string | null | undefined, fallback = "/dashboard"): string {
  const target = new URL(safeNextPath(rawNext, fallback), origin);
  if (target.origin !== new URL(origin).origin) return new URL(fallback, origin).toString();
  return target.toString();
}
