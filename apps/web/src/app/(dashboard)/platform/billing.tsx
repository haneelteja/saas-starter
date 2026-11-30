"use client";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/apiClient";
import { formatDate, formatInr } from "@/lib/useBilling";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PasswordInput } from "@/components/ui/password-input";
import { Select } from "@/components/ui/select";
import { Paged } from "@/components/TablePagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export interface PlanRow {
  id: string;
  key: string;
  name: string;
  isTrial: boolean;
  priceInr: number;
  messageLimit: number;
  durationDays: number;
  active: boolean;
}
export interface CustomerRow {
  orgId: string;
  name: string;
  planName: string;
  planIsTrial: boolean;
  balance: number;
  sentInPeriod: number;
  periodEnd: string | null;
  unlimited: boolean;
  held: boolean;
  block: "held" | "expired" | "exhausted" | null;
  /** Optional features switched on for this customer, by key (see ORG_FEATURES in packages/core). */
  features: Record<string, boolean>;
}
export interface FeatureDef {
  key: string;
  label: string;
  description: string;
}
export interface BillingOverview {
  featureDefs: FeatureDef[];
  plans: PlanRow[];
  payments: { gateway: string; enabled: boolean; env: "test" | "prod"; keySet: boolean; ready: boolean; returnUrl: string; webhookUrl: string };
  customers: CustomerRow[];
  orders: { txnid: string; orgName: string; planName: string; status: string; amountInr: number; createdAt: string; paidAt: string | null }[];
}
type Saved = () => Promise<void>;

const messageOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const isWhole = (v: string, min = 0) => v.trim() !== "" && Number.isInteger(Number(v)) && Number(v) >= min;

function Head({ title, note }: { title: string; note?: string }) {
  return (
    <div className="section-head">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2>{title}</h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
    </div>
  );
}

export function PlansCard({ plans, onSaved }: { plans: PlanRow[]; onSaved: Saved }) {
  return (
    <section className="panel">
      <Head title="Plans" note="Changes apply to purchases made from now on. A plan's allowance is counted in units: rename them to what you sell." />
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Price (₹)</TableHead>
              <TableHead>Credits</TableHead>
              <TableHead>Days</TableHead>
              <TableHead>Offered</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((p) => (
              <PlanEditor key={`${p.id}:${p.name}:${p.priceInr}:${p.messageLimit}:${p.durationDays}:${p.active}`} plan={p} onSaved={onSaved} />
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="hint mt-2 text-xs">The Trial is free and every new organization starts on it. Organizations that existed before plans were introduced were given a 30-day Trial.</p>
      <NewPlan onSaved={onSaved} />
    </section>
  );
}

const cell = "h-7 rounded border border-border bg-card px-1.5 text-sm";

function PlanEditor({ plan: p, onSaved }: { plan: PlanRow; onSaved: Saved }) {
  const [name, setName] = useState(p.name);
  const [price, setPrice] = useState(String(p.priceInr));
  const [limit, setLimit] = useState(String(p.messageLimit));
  const [days, setDays] = useState(String(p.durationDays));
  const [active, setActive] = useState(p.active);
  const [busy, setBusy] = useState(false);
  const valid = name.trim() !== "" && isWhole(limit) && isWhole(days, 1) && (p.isTrial || isWhole(price, 1));
  const dirty = name !== p.name || price !== String(p.priceInr) || limit !== String(p.messageLimit) || days !== String(p.durationDays) || active !== p.active;
  async function save() {
    setBusy(true);
    try {
      await apiFetch(`/v1/platform/plans/${p.id}`, {
        method: "PUT",
        body: JSON.stringify({ name: name.trim(), ...(p.isTrial ? {} : { priceInr: Number(price) }), messageLimit: Number(limit), durationDays: Number(days), ...(p.isTrial ? {} : { active }) }),
        notify: "Plan saved",
      });
      await onSaved();
    } catch (e) {
      toast.error(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-1.5">
          <input aria-label={`Name of ${p.key}`} className={cn(cell, "w-28")} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          {p.isTrial && <Badge variant="outline">Trial</Badge>}
        </div>
      </TableCell>
      <TableCell>
        <input aria-label={`Price of ${p.name}`} className={cn(cell, "w-24")} type="number" min={1} value={price} disabled={p.isTrial} onChange={(e) => setPrice(e.target.value)} />
      </TableCell>
      <TableCell>
        <input aria-label={`Credits in ${p.name}`} className={cn(cell, "w-24")} type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} />
      </TableCell>
      <TableCell>
        <input aria-label={`Days in ${p.name}`} className={cn(cell, "w-16")} type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
      </TableCell>
      <TableCell>
        <input type="checkbox" aria-label={`${p.name} is offered`} checked={active} disabled={p.isTrial} onChange={(e) => setActive(e.target.checked)} />
      </TableCell>
      <TableCell>
        <Button size="sm" variant="outline" disabled={!dirty || !valid || busy} onClick={save}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </Button>
      </TableCell>
    </TableRow>
  );
}

function NewPlan({ onSaved }: { onSaved: Saved }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [limit, setLimit] = useState("");
  const [days, setDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^[a-z0-9][a-z0-9_-]{1,29}$/.test(key) && name.trim() !== "" && isWhole(price, 1) && isWhole(limit) && isWhole(days, 1);
  async function add() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/v1/platform/plans", { method: "POST", body: JSON.stringify({ key, name: name.trim(), priceInr: Number(price), messageLimit: Number(limit), durationDays: Number(days) }), notify: "Plan added" });
      setOpen(false);
      setKey("");
      setName("");
      setPrice("");
      setLimit("");
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't add the plan."));
    } finally {
      setBusy(false);
    }
  }
  if (!open)
    return (
      <div className="mt-2">
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Add a plan
        </Button>
      </div>
    );
  return (
    <div className="mt-3 rounded-lg border border-border p-3">
      <div className="grid gap-x-3 sm:grid-cols-5">
        <div className="field">
          <label htmlFor="np-key">Short code</label>
          <input id="np-key" value={key} onChange={(e) => setKey(e.target.value.toLowerCase())} placeholder="gold" />
        </div>
        <div className="field">
          <label htmlFor="np-name">Name</label>
          <input id="np-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Gold" maxLength={40} />
        </div>
        <div className="field">
          <label htmlFor="np-price">Price (₹)</label>
          <input id="np-price" type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="np-limit">Credits</label>
          <input id="np-limit" type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="np-days">Days</label>
          <input id="np-days" type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
        </div>
      </div>
      {error && (
        <p className="text-xs text-destructive-ink" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </Button>
        <Button size="sm" onClick={add} disabled={!valid || busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Add plan
        </Button>
      </div>
    </div>
  );
}

export function PaymentsCard({ payments, onSaved }: { payments: BillingOverview["payments"]; onSaved: Saved }) {
  const [merchantKey, setMerchantKey] = useState("");
  const [salt, setSalt] = useState("");
  const [busy, setBusy] = useState<"key" | "remove" | "switch" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "key" | "remove" | "switch", fn: () => Promise<unknown>) {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      await onSaved();
    } catch (e) {
      setError(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(null);
    }
  }
  const saveKey = () =>
    run("key", async () => {
      await apiFetch("/v1/platform/payments-key", { method: "PUT", body: JSON.stringify({ merchantKey, salt }), notify: "Keys saved" });
      setMerchantKey("");
      setSalt("");
    });
  const setSettings = (body: object, note: string) => run("switch", () => apiFetch("/v1/platform/payments", { method: "PUT", body: JSON.stringify(body), notify: note }));

  return (
    <section className="panel">
      <Head title="Online payment" note="Easebuzz" />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={payments.ready ? "success" : "outline"}>{payments.ready ? "Customers can pay" : payments.keySet ? "Keys saved, payment off" : "Not set up"}</Badge>
        <Badge variant={payments.env === "prod" ? "default" : "outline"}>{payments.env === "prod" ? "Live" : "Test mode"}</Badge>
      </div>
      <div className="mt-3 grid items-end gap-x-3 sm:grid-cols-2">
        <div className="field">
          <label htmlFor="pay-env">Environment</label>
          <Select id="pay-env" value={payments.env} disabled={busy !== null} onChange={(e) => void setSettings({ env: e.target.value }, "Environment saved")}>
            <option value="test">Test (no real money)</option>
            <option value="prod">Live (real payments)</option>
          </Select>
          <p className="hint text-xs">The keys must be the ones from the same environment.</p>
        </div>
        <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={payments.enabled} disabled={busy !== null || !payments.keySet} onChange={(e) => void setSettings({ enabled: e.target.checked }, e.target.checked ? "Online payment is on" : "Online payment is off")} />
          Let customers pay for plans online
        </label>
      </div>

      <div className="mt-3 border-t border-border pt-3">
        <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">Merchant keys {payments.keySet ? <Badge variant="success">Saved</Badge> : <Badge variant="outline">Not set</Badge>}</div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="field min-w-[200px] flex-1" style={{ marginBottom: 0 }}>
            <label htmlFor="pay-mk">{payments.keySet ? "Replace the merchant key" : "Merchant key"}</label>
            <PasswordInput id="pay-mk" value={merchantKey} onChange={(e) => setMerchantKey(e.target.value)} placeholder="Merchant key from Easebuzz" />
          </div>
          <div className="field min-w-[200px] flex-1" style={{ marginBottom: 0 }}>
            <label htmlFor="pay-salt">{payments.keySet ? "Replace the merchant secret (salt)" : "Merchant secret (salt)"}</label>
            <PasswordInput id="pay-salt" value={salt} onChange={(e) => setSalt(e.target.value)} placeholder="Merchant secret (salt) from Easebuzz" />
          </div>
          <Button size="sm" onClick={saveKey} disabled={merchantKey.trim().length < 4 || salt.trim().length < 4 || busy !== null}>
            {busy === "key" && <Loader2 className="h-4 w-4 animate-spin" />}
            Save keys
          </Button>
          {payments.keySet && (
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run("remove", () => apiFetch("/v1/platform/payments-key", { method: "DELETE", notify: "Keys removed" }))}>
              Remove
            </Button>
          )}
        </div>
        <p className="hint mt-1.5 text-xs">Both come from your Easebuzz dashboard (the secret is called the salt there). Use Show to check what you pasted. They are stored encrypted and never shown again. Removing them switches online payment off.</p>
        {error && (
          <p className="mt-1.5 text-xs text-destructive-ink" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="mt-3 border-t border-border pt-3">
        <div className="mb-1 text-sm font-semibold">Addresses to give Easebuzz</div>
        <div className="grid gap-x-3 sm:grid-cols-2">
          <div className="field">
            <label>Success and failure return address</label>
            <input readOnly value={payments.returnUrl} aria-readonly="true" />
          </div>
          <div className="field">
            <label>Notification (webhook) address</label>
            <input readOnly value={payments.webhookUrl} aria-readonly="true" />
          </div>
        </div>
        <p className="hint text-xs">Add the webhook address in the Easebuzz dashboard so a payment is recorded even if the customer closes the page before returning. Payments are only accepted when their signature matches your salt.</p>
      </div>
    </section>
  );
}

/** One customer's switch for one optional feature. Saves immediately. */
function FeatureSwitch({ customer: c, feature, onSaved }: { customer: CustomerRow; feature: FeatureDef; onSaved: Saved }) {
  const [busy, setBusy] = useState(false);
  const on = c.features[feature.key] === true;
  async function toggle() {
    setBusy(true);
    try {
      await apiFetch(`/v1/platform/orgs/${c.orgId}/features`, { method: "PUT", body: JSON.stringify({ feature: feature.key, enabled: !on }), notify: on ? `${feature.label} off for ${c.name}` : `${feature.label} on for ${c.name}` });
      await onSaved();
    } catch (e) {
      toast.error(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${feature.label} for ${c.name}`}
      disabled={busy}
      onClick={toggle}
      className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60", on ? "border-transparent bg-primary" : "border-line-strong bg-slate-200 dark:bg-slate-700")}
    >
      <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-6" : "translate-x-1")} />
    </button>
  );
}

const STATE: Record<string, { label: string; tone: "success" | "outline" | "default" }> = {
  ok: { label: "Active", tone: "success" },
  held: { label: "On hold", tone: "outline" },
  exhausted: { label: "Out of units", tone: "outline" },
  expired: { label: "Plan ended", tone: "outline" },
  unlimited: { label: "Unlimited", tone: "default" },
};

export function CustomersCard({ data, onSaved }: { data: BillingOverview; onSaved: Saved }) {
  const [managing, setManaging] = useState<CustomerRow | null>(null);
  return (
    <>
      <section className="panel">
        <Head title="Customers" note="Plan, units left and what has been used this period" />
        {data.featureDefs.length > 0 && <p className="hint mb-2 text-xs">Optional features are off for every customer until you switch them on here: {data.featureDefs.map((f) => f.label).join(", ")}. Add your own in packages/core/src/features.ts.</p>}
        {data.customers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No organizations yet.</p>
        ) : (
          <div>
            <Paged items={data.customers} label="customers">{(pageRows) => (
<Table containerClassName="table-scroll">
              <TableHeader>
                <TableRow>
                  <TableHead>Organization</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="text-right">Left</TableHead>
                  <TableHead className="text-right">Sent</TableHead>
                  <TableHead>Ends</TableHead>
                  <TableHead>Status</TableHead>
                  {data.featureDefs.map((f) => (
                    <TableHead key={f.key}>{f.label}</TableHead>
                  ))}
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((c) => {
                  const s = STATE[c.block ?? (c.unlimited ? "unlimited" : "ok")];
                  return (
                    <TableRow key={c.orgId}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell>{c.planName}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.unlimited ? "∞" : c.balance.toLocaleString("en-IN")}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.sentInPeriod.toLocaleString("en-IN")}</TableCell>
                      <TableCell>{c.periodEnd ? formatDate(c.periodEnd) : "-"}</TableCell>
                      <TableCell>
                        <Badge variant={s.tone}>{s.label}</Badge>
                      </TableCell>
                      {data.featureDefs.map((f) => (
                        <TableCell key={f.key}>
                          <FeatureSwitch customer={c} feature={f} onSaved={onSaved} />
                        </TableCell>
                      ))}
                      <TableCell>
                        <Button size="sm" variant="outline" onClick={() => setManaging(c)}>
                          Manage
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>)}
</Paged>
          </div>
        )}
      </section>

      <section className="panel">
        <Head title="Recent payments" />
        {data.orders.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {data.orders.map((o) => (
              <li key={o.txnid} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  {o.orgName} <span className="text-muted-foreground">· {o.planName} · {formatDate(o.createdAt)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatInr(o.amountInr)}</span>
                  <Badge variant={o.status === "paid" ? "success" : "outline"}>{o.status === "paid" ? "Paid" : o.status === "created" ? "Not completed" : o.status === "mismatch" ? "Needs review" : "Failed"}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ManageDialog customer={managing} plans={data.plans} onClose={() => setManaging(null)} onSaved={onSaved} />
    </>
  );
}

function ManageDialog({ customer, plans, onClose, onSaved }: { customer: CustomerRow | null; plans: PlanRow[]; onClose: () => void; onSaved: Saved }) {
  const [planId, setPlanId] = useState("");
  const [add, setAdd] = useState("");
  const [extend, setExtend] = useState("");
  const [unlimited, setUnlimited] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addOk = add.trim() === "" || (Number.isInteger(Number(add)) && Math.abs(Number(add)) <= 100_000_000);
  const extendOk = extend.trim() === "" || (Number.isInteger(Number(extend)) && Math.abs(Number(extend)) <= 3660);
  const nothing = !planId && add.trim() === "" && extend.trim() === "" && unlimited === null;

  function close() {
    setPlanId("");
    setAdd("");
    setExtend("");
    setUnlimited(null);
    setError(null);
    onClose();
  }
  async function save() {
    if (!customer) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/v1/platform/orgs/${customer.orgId}/billing`, {
        method: "PUT",
        body: JSON.stringify({
          ...(planId ? { planId } : {}),
          ...(add.trim() !== "" ? { addMessages: Number(add) } : {}),
          ...(extend.trim() !== "" ? { extendDays: Number(extend) } : {}),
          ...(unlimited !== null ? { unlimited } : {}),
        }),
        notify: "Saved",
      });
      await onSaved();
      close();
    } catch (e) {
      setError(messageOf(e, "Couldn't save."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!customer} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{customer?.name}</DialogTitle>
          <DialogDescription>
            {customer ? `${customer.planName} plan. ${customer.unlimited ? "No limit." : `${customer.balance.toLocaleString("en-IN")} credits left.`}` : ""} Leave a field empty to leave it as it is.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <div className="field">
            <label htmlFor="mg-plan">Give a plan (adds its credits and starts a new period)</label>
            <Select id="mg-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">No change</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.messageLimit.toLocaleString("en-IN")} credits, {p.durationDays} days)
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-x-3 sm:grid-cols-2">
            <div className="field">
              <label htmlFor="mg-add">Add credits (negative takes away)</label>
              <input id="mg-add" type="number" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="0" />
            </div>
            <div className="field">
              <label htmlFor="mg-ext">Extend the period by days</label>
              <input id="mg-ext" type="number" value={extend} onChange={(e) => setExtend(e.target.value)} placeholder="0" />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={unlimited ?? customer?.unlimited ?? false} onChange={(e) => setUnlimited(e.target.checked)} />
            No limit (usage is still counted)
          </label>
          {error && (
            <p className="text-sm text-destructive-ink" role="alert">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={nothing || !addOk || !extendOk || busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
