"use client";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { useWorkspace } from "@/components/WorkspaceProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Prefs {
  updates: boolean;
  attention: boolean;
  hideDetails: boolean;
  mutedProjectIds: string[];
}

function Row({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 hover:bg-muted/40">
      <input id={id} type="checkbox" className="mt-0.5 h-4 w-4 cursor-pointer accent-sky-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex flex-col">
        <span className="text-sm font-medium text-foreground">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

/**
 * What this person gets alerts for: the kinds of event, which projects to leave quiet, and whether details
 * may appear on a lock screen. One set of choices for all of their devices.
 */
export function AlertSettingsDialog({ onClose }: { onClose: () => void }) {
  const { projects } = useWorkspace();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    apiFetch<Prefs>("/v1/push/preferences")
      .then((p) => live && setPrefs(p))
      .catch(() => live && setLoadError(true));
    return () => {
      live = false;
    };
  }, []);

  function toggleProject(id: string, on: boolean) {
    setPrefs((p) => (p ? { ...p, mutedProjectIds: on ? p.mutedProjectIds.filter((x) => x !== id) : [...new Set([...p.mutedProjectIds, id])] } : p));
  }

  async function save() {
    if (!prefs) return;
    setSaving(true);
    try {
      await apiFetch("/v1/push/preferences", { method: "PUT", body: JSON.stringify(prefs), notify: "Alert settings saved" });
      onClose();
    } catch {
      // apiFetch already showed the error; the window stays open so nothing is lost
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Alert settings</DialogTitle>
          <DialogDescription>These apply to every device where you have alerts on.</DialogDescription>
        </DialogHeader>
        {loadError ? (
          <p className="text-sm text-destructive-ink">Couldn&apos;t load your settings. Close this and try again.</p>
        ) : !prefs ? (
          <div role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tell me about</legend>
              <Row id="alert-updates" label="Updates" hint="Events from your projects. Rename this and add the alerts you send." checked={prefs.updates} onChange={(v) => setPrefs({ ...prefs, updates: v })} />
              <Row
                id="alert-attention"
                label="Sending problems"
                hint="When usage stops: plan used up or ended, or put on hold. Sent to owners and admins."
                checked={prefs.attention}
                onChange={(v) => setPrefs({ ...prefs, attention: v })}
              />
            </fieldset>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Privacy</legend>
              <Row
                id="alert-hide-names"
                label="Hide details on the lock screen"
                hint="Alerts leave out names and details. Tapping one still opens the right page."
                checked={prefs.hideDetails}
                onChange={(v) => setPrefs({ ...prefs, hideDetails: v })}
              />
            </fieldset>
            {projects.length > 0 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Projects</legend>
                {projects.map((p) => (
                  <Row key={p.id} id={`alert-project-${p.id}`} label={p.name} hint="Alerts for this project" checked={!prefs.mutedProjectIds.includes(p.id)} onChange={(on) => toggleProject(p.id, on)} />
                ))}
              </fieldset>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!prefs || saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
