"use client";
import { useCallback, useEffect, useState } from "react";
import { BellRing, Download, Loader2 } from "lucide-react";
import { ApiError, errorMessage } from "@/lib/apiClient";
import { logError, messageOf } from "@/lib/logger";
import { canInstall, currentPushState, disablePush, enablePush, onInstallAvailabilityChange, promptInstall, sendTestPush, type PushState } from "@/lib/pushClient";
import { toast } from "@/lib/toast";

/**
 * Alerts on this device (phone or computer) and the "install app" offer. Lives at the bottom of the bell menu.
 * Turning alerts on asks the browser for permission, so it only happens when the person taps the button.
 */
export function DeviceAlerts({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [installable, setInstallable] = useState(false);

  const refresh = useCallback(() => {
    void currentPushState().then(setState);
  }, []);
  useEffect(() => {
    refresh();
    setInstallable(canInstall());
    return onInstallAvailabilityChange(() => setInstallable(canInstall()));
  }, [refresh]);

  async function run(fn: () => Promise<void>, what: string) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      // The request client already logged a failed request and toasted it; anything else is reported here.
      if (!(err instanceof ApiError)) logError({ source: "ui", module: "DeviceAlerts", functionName: what, message: messageOf(err), error: err });
      // The same words the request client uses, so a failed change that it already toasted is not shown twice.
      toast.error(err instanceof ApiError ? errorMessage(err) : err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
      refresh();
    }
  }

  if (!state) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-border bg-subtle px-3 py-2.5 text-xs">
      {state.kind === "unsupported" && (
        <p className="text-muted-foreground">
          {state.reason === "install-first"
            ? "To get alerts on an iPhone, add the app to your Home screen first (Share, then Add to Home Screen), then open it from there."
            : "This browser can't show alerts. Try Chrome on Android or a desktop browser."}
        </p>
      )}
      {state.kind === "blocked" && <p className="text-muted-foreground">Alerts are blocked for this site. Allow notifications in your browser settings to turn them on.</p>}
      {state.kind === "off" && (
        <button type="button" disabled={busy} onClick={() => run(enablePush, "enablePush")} className="flex items-center gap-2 text-left font-medium text-primary-ink hover:underline disabled:opacity-60">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />}
          Get alerts on this device
        </button>
      )}
      {state.kind === "on" && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <BellRing className="h-3.5 w-3.5 text-emerald-600" />
            Alerts are on for this device
          </span>
          {onOpenSettings && (
            <button type="button" onClick={onOpenSettings} className="font-medium text-primary-ink hover:underline">
              Choose what you get
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => run(sendTestPush, "sendTestPush")} className="font-medium text-primary-ink hover:underline disabled:opacity-60">
            Send a test
          </button>
          <button type="button" disabled={busy} onClick={() => run(disablePush, "disablePush")} className="text-muted-foreground hover:underline disabled:opacity-60">
            Turn off
          </button>
        </div>
      )}
      {installable && (
        <button type="button" onClick={() => void promptInstall()} className="flex items-center gap-2 text-left font-medium text-primary-ink hover:underline">
          <Download className="h-3.5 w-3.5" />
          Install the app on this device
        </button>
      )}
    </div>
  );
}
