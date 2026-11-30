import { APP_NAME } from "@/lib/appInfo";

/** Which layer of the app the error came from, for filtering the console. */
export type ErrorSource = "api" | "network" | "component" | "runtime" | "ui";

export interface LogErrorInput {
  source: ErrorSource;
  module: string; // e.g. "apiClient", "TeamSettings"
  message: string;
  error?: unknown; // original thrown value, for the stack
  /** The function or handler, when `module` alone does not say (e.g. "sendInvite"). */
  functionName?: string;
  endpoint?: string; // "POST /v1/orgs/:orgId/invites"
  status?: number;
  /** The API's own code for this failure, e.g. "API_NOT_FOUND". */
  errorCode?: string;
  /** The API's request id: the same id is in the server log. */
  requestId?: string;
  params?: Record<string, unknown>; // sanitized here; never raw credentials/tokens
  /** Anything else worth knowing (ids, counts, the screen). Sanitized here too. */
  metadata?: Record<string, unknown>;
  /** React's component stack, from an error boundary. */
  componentStack?: string;
}

const SENSITIVE = /pass(word)?|token|secret|credential|api[-_]?key|authorization|cookie|session|otp|cvv|card/i;
const MAX_STRING = 500;

/** Redacts sensitive keys at any depth and shortens long values; safe on cycles. */
export function sanitize(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…[${value.length} chars]` : value;
  if (typeof value !== "object") return String(value);
  if (seen.has(value)) return "[circular]";
  if (depth >= 4) return "[nested]";
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => sanitize(v, depth + 1, seen));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SENSITIVE.test(k) ? "[redacted]" : sanitize(v, depth + 1, seen)]));
}

/** A message for an unknown thrown value. */
export function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(sanitize(e));
  } catch {
    return String(e);
  }
}

/** The structured record that is logged (exported so tests and reporters can use the same shape). */
export function buildErrorRecord(input: LogErrorInput) {
  const err = input.error;
  return {
    app: APP_NAME,
    timestamp: new Date().toISOString(),
    source: input.source,
    errorType: err instanceof Error ? err.name : typeof err === "undefined" ? "Error" : typeof err,
    module: input.module,
    functionName: input.functionName,
    endpoint: input.endpoint,
    status: input.status,
    errorCode: input.errorCode,
    requestId: input.requestId,
    message: input.message,
    params: input.params ? sanitize(input.params) : undefined,
    metadata: input.metadata ? sanitize(input.metadata) : undefined,
    page: typeof window !== "undefined" ? window.location.pathname : undefined,
    stack: err instanceof Error ? err.stack : undefined,
    componentStack: input.componentStack,
  };
}

/**
 * Single chokepoint for every error this app logs to the console, so "search the console for [App]" always
 * works. Prints a readable block plus the same record as an expandable object. Never throws itself; logging a
 * failure must never become a second failure.
 */
export function logError(input: LogErrorInput): void {
  try {
    const r = buildErrorRecord(input);
    console.error(
      `[App] [${r.source}] ${r.errorCode ?? r.errorType}: ${r.message}\n` +
        `  time:      ${r.timestamp}\n` +
        `  module:    ${r.module}${r.functionName ? `.${r.functionName}` : ""}\n` +
        (r.endpoint ? `  endpoint:  ${r.endpoint}\n` : "") +
        (r.status != null ? `  status:    ${r.status}\n` : "") +
        (r.requestId ? `  requestId: ${r.requestId}\n` : "") +
        (r.page ? `  page:      ${r.page}\n` : "") +
        (r.params ? `  params:    ${JSON.stringify(r.params)}\n` : "") +
        (r.metadata ? `  metadata:  ${JSON.stringify(r.metadata)}\n` : "") +
        (r.stack ? `  stack:     ${r.stack}\n` : "") +
        (r.componentStack ? `  components:${r.componentStack}` : ""),
      r
    );
  } catch {
    // never let the logger itself throw
  }
}
