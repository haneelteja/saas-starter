"use client";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/apiClient";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Paged } from "@/components/TablePagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const AI_PROVIDERS = [
  { id: "openrouter", label: "OpenRouter" },
  { id: "anthropic", label: "Anthropic (Claude)" },
  { id: "openai", label: "OpenAI" },
  { id: "gemini", label: "Google Gemini" },
] as const;

export interface Template {
  key: "invite" | "welcome" | "connection_alert";
  label: string;
  subject: string;
  body: string | null;
  bodyLabel: string | null;
  placeholders: string[];
  override: { subject: string; body: string | null } | null;
}
export interface Settings {
  ai: { enabled: boolean; provider: string; model: string; defaultMonthlyCallsPerOrg: number; keySet: boolean; keyProvider: string | null };
  email: { fromName: string; fromAddress: string | null; deliveryConfigured: boolean };
  templates: Template[];
}
export interface UsageRow {
  orgId: string;
  name: string;
  used: number;
  limit: number;
  hasOverride: boolean;
}
export interface Usage {
  period: string;
  defaultLimit: number;
  organizations: UsageRow[];
}

export function messageOf(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

export function AiCard({ settings, onSaved }: { settings: Settings; onSaved: () => Promise<void> }) {
  const [enabled, setEnabled] = useState(settings.ai.enabled);
  const [provider, setProvider] = useState(settings.ai.provider);
  const [model, setModel] = useState(settings.ai.model);
  const [cap, setCap] = useState(String(settings.ai.defaultMonthlyCallsPerOrg));
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState<"settings" | "key" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const capNum = Number(cap);
  const capBad = cap.trim() === "" || !Number.isInteger(capNum) || capNum < 0;
  const dirty = enabled !== settings.ai.enabled || model !== settings.ai.model || cap !== String(settings.ai.defaultMonthlyCallsPerOrg);

  async function saveSettings() {
    setBusy("settings");
    setError(null);
    try {
      await apiFetch("/v1/platform/settings", { method: "PUT", body: JSON.stringify({ ai: { enabled, model, defaultMonthlyCallsPerOrg: capNum } }), notify: "AI settings saved" });
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(null);
    }
  }
  async function saveKey() {
    setBusy("key");
    setError(null);
    try {
      await apiFetch("/v1/platform/ai-key", { method: "PUT", body: JSON.stringify({ provider, apiKey }), notify: "Key saved" });
      setApiKey("");
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't save the key."));
    } finally {
      setBusy(null);
    }
  }
  async function removeKey() {
    setBusy("remove");
    setError(null);
    try {
      await apiFetch("/v1/platform/ai-key", { method: "DELETE", notify: "Key removed" });
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't remove the key."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel">
      <div className="section-head">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2>AI for customers without their own</h2>
          <span className="text-xs text-muted-foreground">A customer&apos;s own AI key is always used first</span>
        </div>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <span>Let customers with no AI connection use the platform&apos;s</span>
      </label>
      <div className="mt-3 grid gap-x-3 sm:grid-cols-3">
        <div className="field">
          <label htmlFor="plat-provider">Provider for the key</label>
          <Select id="plat-provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
            {AI_PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="field">
          <label htmlFor="plat-model">Model (optional)</label>
          <input id="plat-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Provider default" />
        </div>
        <div className="field">
          <label htmlFor="plat-cap">AI calls per customer per month</label>
          <input id="plat-cap" type="number" inputMode="numeric" min={0} value={cap} onChange={(e) => setCap(e.target.value)} aria-invalid={capBad || undefined} className={cn(capBad && "border-destructive")} />
        </div>
      </div>
      {capBad && <p className="text-xs text-destructive-ink">Enter a whole number, 0 or more.</p>}
      <div className="flex justify-end">
        <Button size="sm" onClick={saveSettings} disabled={!dirty || capBad || !!busy}>
          {busy === "settings" && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </Button>
      </div>

      <div className="mt-3 border-t border-border pt-3">
        <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
          Platform key
          {settings.ai.keySet ? <Badge variant="success">Saved ({settings.ai.keyProvider})</Badge> : <Badge variant="outline">Not set</Badge>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="field min-w-[220px] flex-1" style={{ marginBottom: 0 }}>
            <label htmlFor="plat-key">{settings.ai.keySet ? "Replace the key" : "API key"} for {AI_PROVIDERS.find((p) => p.id === provider)?.label}</label>
            <Input id="plat-key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Paste the key" />
          </div>
          <Button size="sm" onClick={saveKey} disabled={!apiKey.trim() || !!busy}>
            {busy === "key" && <Loader2 className="h-4 w-4 animate-spin" />}
            Test and save
          </Button>
          {settings.ai.keySet && (
            <Button size="sm" variant="outline" onClick={removeKey} disabled={!!busy}>
              Remove
            </Button>
          )}
        </div>
        <p className="hint mt-1.5 text-xs">The key is checked with the provider, then stored encrypted. It is never shown again. Customers are charged nothing; this spend is yours, which is why each customer has a monthly limit.</p>
        {error && <p className="mt-1.5 text-xs text-destructive-ink" role="alert">{error}</p>}
      </div>
    </section>
  );
}

export function EmailCard({ settings, onSaved }: { settings: Settings; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(settings.email.fromName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/v1/platform/settings", { method: "PUT", body: JSON.stringify({ email: { fromName: name } }), notify: "Sender name saved" });
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="section-head">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2>Platform emails</h2>
          <span className="text-xs text-muted-foreground">Invites, welcome and connection alerts</span>
        </div>
      </div>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <div className="field">
          <label>Sending address</label>
          <input value={settings.email.fromAddress ?? "Not set"} readOnly aria-readonly="true" />
          <p className="hint text-xs">{settings.email.deliveryConfigured ? "Fixed with the deployment." : "Platform email isn't fully set up (PLATFORM_RESEND_API_KEY and PLATFORM_EMAIL_FROM), so these emails can't be sent."}</p>
        </div>
        <div className="field">
          <label htmlFor="plat-from-name">Sender name</label>
          <input id="plat-from-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </div>
      </div>
      <div className="flex items-center justify-end gap-3">
        {error && <span className="text-xs text-destructive-ink" role="alert">{error}</span>}
        <Button size="sm" onClick={save} disabled={name === settings.email.fromName || busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </Button>
      </div>
    </section>
  );
}

export function UsageCard({ usage, onSaved }: { usage: Usage; onSaved: () => Promise<void> }) {
  return (
    <section className="panel">
      <div className="section-head">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2>Customer AI allowances</h2>
          <span className="text-xs text-muted-foreground">
            Platform AI calls in {usage.period}. Default {usage.defaultLimit} each.
          </span>
        </div>
      </div>
      {usage.organizations.length === 0 ? (
        <p className="text-sm text-muted-foreground">No organizations yet.</p>
      ) : (
        <div>
          <Paged items={usage.organizations} label="organizations">{(pageRows) => (
<Table containerClassName="table-scroll">
            <TableHeader>
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead className="text-right">Used</TableHead>
                <TableHead>Allowance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((o) => (
                <UsageRowEditor key={o.orgId} row={o} onSaved={onSaved} />
              ))}
            </TableBody>
          </Table>)}
</Paged>
        </div>
      )}
    </section>
  );
}

function UsageRowEditor({ row, onSaved }: { row: UsageRow; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(String(row.limit));
  const [busy, setBusy] = useState(false);
  const n = Number(value);
  const bad = value.trim() === "" || !Number.isInteger(n) || n < 0;
  async function save(next: number | null) {
    setBusy(true);
    try {
      await apiFetch(`/v1/platform/orgs/${row.orgId}/limits`, { method: "PUT", body: JSON.stringify({ aiMonthlyCalls: next }), notify: next === null ? "Back to the default" : "Allowance saved" });
      await onSaved();
    } catch (e) {
      toast.error(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  }
  const over = row.used >= row.limit;
  return (
    <TableRow>
      <TableCell className="font-medium">{row.name}</TableCell>
      <TableCell className={cn("text-right tabular-nums", over && "text-[var(--warn-ink)]")}>
        {row.used} / {row.limit}
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-1.5">
          <input
            aria-label={`Monthly allowance for ${row.name}`}
            type="number"
            inputMode="numeric"
            min={0}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={bad || undefined}
            className={cn("h-7 w-20 rounded border border-border bg-card px-1.5 text-sm", bad && "border-destructive")}
          />
          <Button size="sm" variant="outline" onClick={() => save(n)} disabled={bad || busy || value === String(row.limit)}>
            Set
          </Button>
          {row.hasOverride && (
            <Button size="sm" variant="ghost" onClick={() => save(null)} disabled={busy}>
              Use default
            </Button>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

export function TemplatesCard({ templates, onSaved }: { templates: Template[]; onSaved: () => Promise<void> }) {
  return (
    <section className="panel">
      <div className="section-head">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2>Email wording</h2>
          <span className="text-xs text-muted-foreground">Change what the platform&apos;s emails say</span>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        {templates.map((t) => (
          <TemplateEditor key={`${t.key}:${t.override?.subject ?? ""}:${t.override?.body ?? ""}`} template={t} onSaved={onSaved} />
        ))}
      </div>
    </section>
  );
}

function TemplateEditor({ template: t, onSaved }: { template: Template; onSaved: () => Promise<void> }) {
  const current = t.override ?? { subject: t.subject, body: t.body };
  const [subject, setSubject] = useState(current.subject);
  const [body, setBody] = useState(current.body ?? "");
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dirty = subject !== current.subject || body !== (current.body ?? "");
  async function save() {
    setBusy("save");
    setError(null);
    try {
      await apiFetch(`/v1/platform/email-templates/${t.key}`, { method: "PUT", body: JSON.stringify({ subject, body: t.bodyLabel ? body : null }), notify: "Wording saved" });
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(null);
    }
  }
  async function reset() {
    setBusy("reset");
    setError(null);
    try {
      await apiFetch(`/v1/platform/email-templates/${t.key}`, { method: "DELETE", notify: "Back to the built-in wording" });
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't reset."));
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
        {t.label}
        {t.override && <Badge variant="default">Changed</Badge>}
      </div>
      <div className="field">
        <label htmlFor={`tpl-${t.key}-subject`}>Subject</label>
        <input id={`tpl-${t.key}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
      </div>
      {t.bodyLabel && (
        <div className="field">
          <label htmlFor={`tpl-${t.key}-body`}>{t.bodyLabel}</label>
          <textarea id={`tpl-${t.key}-body`} rows={3} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} style={{ minHeight: 0, resize: "vertical" }} />
        </div>
      )}
      <p className="hint text-xs">
        You can use{" "}
        {t.placeholders.map((p, i) => (
          <span key={p}>
            {i > 0 && ", "}
            <code>{`{{${p}}}`}</code>
          </span>
        ))}
        . Layout and links stay as they are.
      </p>
      <div className="mt-2 flex items-center justify-end gap-2">
        {error && <span className="mr-auto text-xs text-destructive-ink" role="alert">{error}</span>}
        {t.override && (
          <Button size="sm" variant="ghost" onClick={reset} disabled={!!busy}>
            {busy === "reset" && <Loader2 className="h-4 w-4 animate-spin" />}
            Use built-in wording
          </Button>
        )}
        <Button size="sm" onClick={save} disabled={!dirty || !subject.trim() || !!busy}>
          {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </Button>
      </div>
    </div>
  );
}
