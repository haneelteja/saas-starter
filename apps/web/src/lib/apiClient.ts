import { createClient } from "@/lib/supabase/client";
import { logError } from "@/lib/logger";
import { toast } from "@/lib/toast";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  status: number;
  body: unknown;
  /** The API's stable code for this failure (e.g. "API_NOT_FOUND"), when it sent one. */
  errorCode?: string;
  /** The API's request id: the same id appears in the server log. */
  requestId?: string;
  constructor(status: number, body: unknown) {
    super(typeof body === "object" && body && "message" in body ? String((body as { message?: unknown }).message) : `API error ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    if (body && typeof body === "object") {
      const b = body as { errorCode?: unknown; requestId?: unknown };
      if (typeof b.errorCode === "string") this.errorCode = b.errorCode;
      if (typeof b.requestId === "string") this.requestId = b.requestId;
    }
  }
}

/** The server answered, but not with what this app expects (not JSON where JSON was needed). */
export class InvalidResponseError extends Error {
  constructor(message = "The server sent a response this app could not read. Please try again.") {
    super(message);
    this.name = "InvalidResponseError";
  }
}

/** No answer within the time allowed. */
export class TimeoutError extends Error {
  constructor(message = "The server took too long to answer. Please try again.") {
    super(message);
    this.name = "TimeoutError";
  }
}

/** A hosted free-tier API can take a while to wake up, so this is generous. */
const REQUEST_TIMEOUT_MS = 60_000;

/** Distinct from ApiError: thrown when fetch() itself never got a response
 * (DNS failure, offline, CORS, a Render cold-start that times out before
 * any bytes arrive) — there's no status/body to report, which is itself
 * useful information, not a degraded ApiError. */
export class NetworkError extends Error {
  constructor(message?: string) {
    super(message);
    this.name = "NetworkError";
  }
}

function safeJsonParse(text: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === "object" && parsed ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Success message for a mutating request, by endpoint. First match wins, so
 * specific paths come before generic ones. `null` = stay silent (redirects
 * and read-like POSTs that already show their result on screen). */
const SUCCESS_MESSAGES: Array<[RegExp, string | null]> = [
  [/\/oauth\/[^/]+\/start$/, null],
  [/\/insights\/ai$/, null],
  [/\/sources\/[^/]+\/token$/, null],
  [/\/run-due$/, "Queued. Due steps go out within a minute or two"],
  [/\/send-now$/, "Message sent"],
  [/\/contacts\/[^/]+\/research$/, "AI analysis started. Results in 1–3 minutes."],
  [/\/send-test-(email|whatsapp)$/, "Test message sent"],
  [/\/reports\/configs\/[^/]+\/send-test/, "Test report sent"],
  [/\/test$/, "Connection tested successfully"],
  [/\/submit-whatsapp$/, "Template submitted to Meta for approval"],
  [/\/ai-generate$/, "Templates generated"],
  [/\/ai-rewrite$/, "Template rewritten"],
  [/\/versions\/[^/]+\/revert$/, "Earlier version restored"],
  [/\/contacts\/import$/, "Leads imported"],
  [/\/contacts\/reset-status$/, "Statuses reset"],
  [/\/contacts\/bulk-(priority|sequence)$/, "Leads updated"],
  [/\/status-log$/, "Status update added"],
  [/\/sources\/[^/]+\/sync$/, "Sync started"],
  [/\/invites\/accept$/, "Invite accepted"],
  [/\/invites\/[^/]+\/revoke$/, "Invite revoked"],
  [/\/invites$/, "Invite sent"],
  [/\/kb\/folders$/, "Folder created"],
  [/\/kb\/assets$/, "Uploaded"],
  [/\/connections$/, "Connected"],
  [/\/templates$/, "Template created"],
  [/\/templates\/[^/]+$/, "Template saved"],
  [/\/sequence$/, "Sequence saved"],
  [/\/sources$/, "Lead source added"],
  [/\/contacts$/, "Lead added"],
];

function successMessage(method: string, path: string): string | null {
  // DELETE first: bulk lead delete is DELETE /contacts, which would otherwise
  // match the POST-only "Lead added" pattern below.
  if (method === "DELETE") return "Deleted";
  const bare = path.split("?")[0];
  for (const [re, msg] of SUCCESS_MESSAGES) if (re.test(bare)) return msg;
  if (method === "POST") return "Created";
  return "Saved";
}

/** What a person sees: plain words, never a status code, endpoint or stack. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "Your session has ended. Please sign in again.";
    if (err.status === 403) return "You don't have permission to do that.";
    if (err.status === 429) return "Too many requests. Please wait a moment and try again.";
    if (err.status >= 500) return "Something went wrong on our side. Please try again.";
    if (err.message && !/^API error \d+$/.test(err.message)) return err.message;
    return `Something went wrong (error ${err.status}). Please try again.`;
  }
  if (err instanceof NetworkError || err instanceof TimeoutError || err instanceof InvalidResponseError) return err.message;
  return "Something went wrong. Please try again.";
}

/** `notify`: override the automatic toast for a mutating request — a custom
 * success message, or `false` to stay silent (errors still toast). GETs never
 * toast. */
export type ApiFetchInit = RequestInit & { notify?: string | false };

export async function apiFetch<T = unknown>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const { notify, ...rest } = init;
  const method = (rest.method ?? "GET").toUpperCase();
  if (method === "GET") return rawApiFetch<T>(path, rest);
  try {
    const result = await rawApiFetch<T>(path, rest);
    const msg = notify === undefined ? successMessage(method, path) : notify;
    if (msg) toast.success(msg);
    return result;
  } catch (err) {
    toast.error(errorMessage(err));
    throw err;
  }
}

/** Same request, never toasts (background calls the user didn't trigger). */
export async function rawApiFetch<T>(path: string, init: RequestInit): Promise<T> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers = new Headers(init.headers);
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  const endpoint = `${init.method ?? "GET"} ${path}`;
  let res: Response;
  try {
    // Explicit no-store: without it, a GET's `cache` mode defaults to the
    // browser's own heuristics, which can serve a stale cached response for a
    // URL it already fetched — invisible normally, but exactly the kind of
    // thing that would make a refetch right after a mutation (e.g. Reset
    // status's refreshProjectData()) silently show pre-mutation data.
    // A caller's own abort signal still works; ours adds the time limit.
    const limit = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = init.signal ? AbortSignal.any([init.signal, limit]) : limit;
    res = await fetch(`${API_URL}${path}`, { ...init, headers, signal, cache: "no-store" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      logError({ source: "network", module: "apiClient", functionName: "rawApiFetch", endpoint, errorCode: "CLIENT_TIMEOUT", message: `No answer within ${REQUEST_TIMEOUT_MS / 1000}s`, error: err });
      throw new TimeoutError();
    }
    // The caller cancelled it on purpose (leaving the page, a newer search): not an error to report.
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    logError({ source: "network", module: "apiClient", functionName: "rawApiFetch", endpoint, errorCode: "CLIENT_NETWORK_FAILURE", message: "Network request failed", error: err });
    throw new NetworkError("Unable to reach the server. Check your connection and try again.");
  }

  if (res.status === 204) return undefined as T;
  const raw = await res.text().catch(() => "");
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : undefined;
  } catch {
    body = undefined;
    if (res.ok) {
      logError({
        source: "api",
        module: "apiClient",
        functionName: "rawApiFetch",
        endpoint,
        status: res.status,
        errorCode: "CLIENT_INVALID_RESPONSE",
        message: "Response was not valid JSON",
        metadata: { contentType: res.headers.get("content-type"), preview: raw.slice(0, 200) },
      });
      throw new InvalidResponseError();
    }
  }
  if (!res.ok) {
    const apiErr = new ApiError(res.status, body);
    logError({
      source: "api",
      module: "apiClient",
      functionName: "rawApiFetch",
      endpoint,
      status: res.status,
      errorCode: apiErr.errorCode,
      requestId: apiErr.requestId,
      message: apiErr.message,
      error: apiErr,
      // Best-effort only — logging a failed request must never itself throw
      // and mask the real ApiError being raised below.
      params: typeof init.body === "string" ? safeJsonParse(init.body) : undefined,
    });
    throw apiErr;
  }
  return body as T;
}
