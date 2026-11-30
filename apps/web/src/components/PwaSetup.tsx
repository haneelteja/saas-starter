"use client";
import { useEffect } from "react";
import { logError, messageOf } from "@/lib/logger";
import { captureInstallPrompt } from "@/lib/pushClient";

/**
 * Mounted once in the root layout: registers the service worker (for the offline page and phone alerts) and keeps
 * the browser's "install app" offer so a button can use it later. Skipped in development, where a service worker
 * only gets in the way.
 */
export function PwaSetup() {
  useEffect(() => {
    const stop = captureInstallPrompt();
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
        logError({ source: "runtime", module: "PwaSetup", functionName: "register", message: messageOf(err), error: err });
      });
    }
    return stop;
  }, []);
  return null;
}
