# Error handling

How failures are caught, logged and shown. Developers read the console or the server log; people see a short, friendly message.

## 1. Architecture

```
 Browser                                              API (Fastify)
 ───────                                              ─────────────
 component crash ──► ErrorBoundary (part of a page)   route throws ──► setErrorHandler ──► structured log (pino) + Sentry (5xx)
                     (dashboard)/error.tsx (a page)                                   └► response body below
                     global-error.tsx (root layout)   any error reply ──► onSend envelope adds status/errorCode/timestamp/requestId
 apiFetch ─────────► ApiError / NetworkError /
                     TimeoutError / InvalidResponseError ──► logError() (console) + toast (what a person reads)
 window error / unhandledrejection ──► GlobalErrorListeners ──► logError()
```

Rules:
- One logging function in the browser (`lib/logger.ts` `logError`) and one error shape from the API.
- People never see status codes, endpoints, stacks or server details. `errorMessage()` in `lib/apiClient.ts` is the only place that turns an error into words.
- Logs never contain secrets: `sanitize()` redacts keys such as password, token, secret, api key, authorization, cookie, session, otp, card at any depth and shortens long values.
- A request cancelled on purpose (`AbortError`) is not an error and is not logged.

## 2. Classification

| Error type | Source | Example | Handling |
|---|---|---|---|
| Render crash in one part of a page | component | a drawer throws while rendering | `ErrorBoundary name="…"` logs it with the component stack and shows "This part could not be shown" with Try again |
| Render crash in a page | component | a dashboard page throws | `(dashboard)/error.tsx`: friendly page, navigation stays |
| Render crash in the root layout | runtime | layout throws | `global-error.tsx` |
| Network failure | network | offline, DNS, CORS | `NetworkError`, code `CLIENT_NETWORK_FAILURE`, toast "Unable to reach the server…" |
| Timeout | network | no answer in 60 s | `TimeoutError`, code `CLIENT_TIMEOUT` |
| Invalid response | api | 200 with HTML instead of JSON | `InvalidResponseError`, code `CLIENT_INVALID_RESPONSE`, logs a 200-character preview |
| 401 | api | session ended | `ApiError`; toast "Your session has ended. Please sign in again." |
| 403 | api | no permission / RLS | toast "You don't have permission to do that." |
| 404 | api | unknown route or record | code `API_NOT_FOUND` |
| 409 / 400 / 429 | api | duplicate, bad input, rate limit | the API's own readable `message` is shown |
| 5xx | api | database down | toast "Something went wrong on our side."; real cause only in server log and Sentry |
| Unhandled promise rejection | runtime | missing `.catch()` | `GlobalErrorListeners` logs it |
| Uncaught error outside React | runtime | timer or handler throws | `GlobalErrorListeners` logs it |

## 3. Console log format

Every error prints one block and the same record as an expandable object. Search the console for `[App]`, or for a code such as `API_NOT_FOUND`.

```
[App] [api] API_FORBIDDEN: You don't have write access to this project.
  time:      2026-11-28T09:41:12.504Z
  module:    apiClient.rawApiFetch
  endpoint:  PATCH /v1/projects/8c1…
  status:    403
  requestId: req-7f3a
  page:      /dashboard
  params:    {"priority":"high","password":"[redacted]"}
  stack:     ApiError: You don't have write access to this project. …
```

Record fields: `app, timestamp, source (api|network|component|runtime|ui), errorType, module, functionName, endpoint, status, errorCode, requestId, message, params, metadata, page, stack, componentStack`.

`requestId` is the same id the API logs for that request, so a browser line leads straight to the server line.

## 4. Frontend pieces

- `lib/logger.ts`: `logError`, `sanitize`, `messageOf`, `buildErrorRecord`.
- `lib/apiClient.ts`: `apiFetch` (toasts for changes) and `rawApiFetch` (no toast). Adds the 60-second limit, classifies failures, reads `errorCode` and `requestId`. `errorMessage(err)` gives the friendly text.
- `components/ErrorBoundary.tsx`: wrap any part of a screen: `<ErrorBoundary name="Chart">…</ErrorBoundary>`. Every dashboard panel is wrapped. `guardedDialog(Component, "Name")` does it for windows and drawers (wrap your own dialogs with it): a crash is logged, a short message is shown and the window closes.
- `components/GlobalErrorListeners.tsx`: window `error` and `unhandledrejection`, mounted in the root layout.
- `app/(dashboard)/error.tsx`, `app/global-error.tsx`: page and root boundaries.

Async pattern in a component:

```tsx
async function save() {
  setSaving(true);
  try {
    await apiFetch(`/v1/projects/${pid}/sequence`, { method: "PUT", body: JSON.stringify(draft) }); // toasts success or the friendly error
  } catch (err) {
    // apiFetch already logged and toasted; only handle what this screen must do (stop a spinner, keep the form open)
  } finally {
    setSaving(false);
  }
}
```

For a background read the person did not start, use `rawApiFetch` (no toast) and show an inline "Unable to load data. Please refresh the page." with a Retry.

## 5. Backend response standard

Every failed response (status 400 and up) has these fields; routes keep sending `error` and `message` as before and may add their own (`issues`, …):

```json
{
  "status": "error",
  "errorCode": "API_INTERNAL_ERROR",
  "error": "internal_error",
  "message": "Something went wrong. Please try again.",
  "details": "Database connection timeout",
  "timestamp": "2026-11-28T09:41:12.504Z",
  "requestId": "req-7f3a"
}
```

- `errorCode`: the route's `error` word in capitals with an `API_` prefix (`API_VALIDATION_ERROR`, `API_FORBIDDEN`, `API_CONFLICT`), else one per HTTP status (`API_NOT_FOUND`, `API_RATE_LIMITED`, `API_UNAVAILABLE`, …). Implemented in `apps/api/src/errorEnvelope.ts` (an `onSend` hook), so no route can forget it.
- `details`: the real cause, only for 5xx and never in production.
- `status` stays a route's own value if it already used one (for example `held`).
- 5xx are logged with the error object and sent to Sentry; the client only gets the generic message.

## 6. Example scenarios

| Scenario | Console | What the person sees |
|---|---|---|
| API failure (403) | block in section 3 | toast: "You don't have permission to do that." |
| Component crash | `[App] [component] Error: Cannot read properties of undefined (reading 'name')` with `module: ProjectPanel.render` and a component stack | notice in the drawer area: "This part could not be shown. The rest of the page still works." |
| Network error | `[App] [network] CLIENT_NETWORK_FAILURE: Network request failed` with endpoint | toast: "Unable to reach the server. Check your connection and try again." |
| Unexpected runtime error | `[App] [runtime] TypeError: …` with `module: window.onerror`, file, line, column | nothing intrusive; the page keeps working |
| Timeout | `CLIENT_TIMEOUT: No answer within 60s` | toast: "The server took too long to answer. Please try again." |

## 7. Practices

- Naming: `module` is the component or file (`ProjectPanel`, `apiClient`), `functionName` the handler (`sendInvite`). Codes are `API_*` from the server and `CLIENT_*` from the browser, in capitals.
- Log once, at the place that knows the context. `rawApiFetch` logs every failed request already, so callers do not log it again.
- No silent failures: never write an empty `catch {}` around something a person asked for. Either show a message or log, and say why in a comment when it is deliberately ignored (cancelled requests, best-effort reads).
- Traceability: send the `requestId` from the browser line to the server log; keep the same words in toasts and docs.
- Keep secrets out: pass request parameters through `params` or `metadata` only (they are sanitized); never log headers, tokens or whole response bodies.
- Test the shape, not the wording: the API envelope (`apps/api/src/errorEnvelope.test.ts`) and the browser logger and request client (`apps/web/src/lib/logger.test.ts`, `apiClient.test.ts`, run with `pnpm --filter web test`) have tests.
- Empty `catch` blocks are allowed only for browser storage that may be blocked and for background reads whose failure `apiFetch` already logged; each says which in a comment.
