"use client";
import { useState } from "react";
import { Bell } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DeviceAlerts } from "@/components/DeviceAlerts";
import { AlertSettingsDialog } from "@/components/AlertSettingsDialog";
import { cn } from "@/lib/utils";

/**
 * The bell in the header. Today it holds the alerts switch for this device (phone or computer) and the "install the
 * app" offer. To show an in-app notification list as well, load your own events here (for example from a table the
 * worker writes to) and render them above <DeviceAlerts />.
 */
export function NotificationBell({ pid, tone = "light" }: { pid?: string | null; tone?: "light" | "dark" }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  if (!pid) return null;
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md",
              tone === "dark" ? "text-slate-300 hover:bg-white/10 hover:text-white" : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
            aria-label="Alerts"
            title="Alerts"
          >
            <Bell className="h-4.5 w-4.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80 p-0">
          <div className="border-b border-border px-3 py-2">
            <span className="text-sm font-semibold text-foreground">Alerts</span>
          </div>
          <DeviceAlerts onOpenSettings={() => setSettingsOpen(true)} />
        </DropdownMenuContent>
      </DropdownMenu>
      {settingsOpen && <AlertSettingsDialog onClose={() => setSettingsOpen(false)} />}
    </>
  );
}
