import type { FastifyInstance } from "fastify";

/**
 * One error shape for every failed response, so the browser can interpret any of them the same way:
 *   { status: "error", errorCode: "API_NOT_FOUND", error, message, details?, timestamp, requestId, ...whatever the route added }
 * Routes keep sending `{ error, message }` as they always have (the screens read those); this adds the rest.
 */

const BY_STATUS: Record<number, string> = {
  400: "API_BAD_REQUEST",
  401: "API_UNAUTHENTICATED",
  402: "API_PAYMENT_REQUIRED",
  403: "API_FORBIDDEN",
  404: "API_NOT_FOUND",
  405: "API_METHOD_NOT_ALLOWED",
  409: "API_CONFLICT",
  413: "API_PAYLOAD_TOO_LARGE",
  422: "API_UNPROCESSABLE",
  429: "API_RATE_LIMITED",
  500: "API_INTERNAL_ERROR",
  502: "API_BAD_GATEWAY",
  503: "API_UNAVAILABLE",
  504: "API_TIMEOUT",
};

/** A stable, searchable code: the route's own `error` word in capitals when it has one, else one for the HTTP status. */
export function errorCodeFor(status: number, error: unknown): string {
  if (typeof error === "string" && /^[a-z][a-z0-9_]{1,60}$/i.test(error)) {
    const upper = error.toUpperCase();
    // The generic words say less than the status does.
    if (upper !== "INTERNAL_ERROR") return `API_${upper.replace(/^API_/, "")}`;
  }
  return BY_STATUS[status] ?? (status >= 500 ? "API_INTERNAL_ERROR" : "API_REQUEST_FAILED");
}

const FALLBACK_MESSAGE: Record<number, string> = {
  401: "Please sign in again.",
  403: "You don't have permission to do that.",
  404: "We couldn't find that.",
  429: "Too many requests. Please wait a moment and try again.",
};

/** Adds the common fields to every error response body (JSON objects only; anything else passes through untouched). */
export function registerErrorEnvelope(app: FastifyInstance): void {
  app.addHook("onSend", async (req, reply, payload) => {
    const status = reply.statusCode;
    if (status < 400 || typeof payload !== "string") return payload;
    if (!String(reply.getHeader("content-type") ?? "").includes("json")) return payload;
    let body: unknown;
    try {
      body = JSON.parse(payload);
    } catch {
      return payload;
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return payload;
    const b = body as Record<string, unknown>;
    return JSON.stringify({
      ...b,
      // A route that already uses `status` for something else keeps it.
      status: b.status ?? "error",
      errorCode: b.errorCode ?? errorCodeFor(status, b.error),
      message: b.message ?? FALLBACK_MESSAGE[status] ?? "Something went wrong. Please try again.",
      timestamp: b.timestamp ?? new Date().toISOString(),
      requestId: b.requestId ?? req.id,
    });
  });
}
