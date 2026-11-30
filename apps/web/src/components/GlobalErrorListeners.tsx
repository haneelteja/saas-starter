"use client";
import { useEffect } from "react";
import { logError, messageOf } from "@/lib/logger";

/**
 * Catches what nothing else does, anywhere in the app (mounted once in the root layout):
 *  - an error thrown outside React's rendering (event handlers, timers, third-party scripts),
 *  - a promise that failed with no .catch().
 * Both are logged with the same structure as every other error. Nothing is shown to people here: there is no
 * screen state to attach a message to, and a render crash is handled by the error boundaries.
 */
export function GlobalErrorListeners() {
  useEffect(() => {
    function onError(e: ErrorEvent) {
      // Browsers raise this harmless notice when a layout observer cannot finish in one frame.
      if (/ResizeObserver loop/i.test(e.message)) return;
      logError({
        source: "runtime",
        module: "window",
        functionName: "onerror",
        message: e.message || "Uncaught error",
        error: e.error,
        metadata: { file: e.filename, line: e.lineno, column: e.colno },
      });
    }
    function onUnhandledRejection(e: PromiseRejectionEvent) {
      // A request cancelled on purpose (leaving the page, a newer search) is not a failure.
      if (e.reason instanceof DOMException && e.reason.name === "AbortError") return;
      logError({ source: "runtime", module: "window", functionName: "unhandledrejection", message: messageOf(e.reason), error: e.reason });
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);
  return null;
}
