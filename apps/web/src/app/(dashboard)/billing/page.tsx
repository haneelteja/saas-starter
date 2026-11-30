"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CreditCard, Loader2, Play } from "lucide-react";
import { useWorkspace } from "@/components/WorkspaceProvider";
import { apiFetch, ApiError } from "@/lib/apiClient";
import { blockMessage, daysLeft, formatDate, formatInr, notifyBillingChanged, useBilling, type PlanInfo } from "@/lib/useBilling";
import { PageTitle } from "@/components/PageTitle";
import { PageSkeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const messageOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** The organization's plan, its remaining credits, buying a plan, and resuming after it was put on hold. */
export default function BillingPage() {
  const { project } = useWorkspace();
  const orgId = project?.org_id ?? null;
  const { billing, failed, reload } = useBilling(orgId);
  const [paymentResult, setPaymentResult] = useState<string | null>(null);
  const [buying, setBuying] = useState<PlanInfo | null>(null);
  const [resuming, setResuming] = useState(false);

  // Coming back from the payment page: say how it went. (The plan itself was added by the server, not by this page.)
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("payment");
    if (!result) return;
    window.history.replaceState(null, "", "/billing");
    setPaymentResult(result);
  }, []);
  // Acted on once the organization is known (it can load after the page does).
  useEffect(() => {
    if (!paymentResult || !orgId) return;
    if (paymentResult === "success") toast.success("Payment received. Your plan has been updated.");
    else if (paymentResult === "failed") toast.error("The payment didn't go through, so your plan hasn't changed.");
    else toast.error("We couldn't confirm your payment yet. If you were charged, your plan updates here once it's confirmed; contact support if it doesn't.");
    void reload();
    notifyBillingChanged();
    if (paymentResult !== "check") return;
    // The bank can be slow to confirm: look again a few times.
    const timers = [4000, 12000, 30000].map((ms) => setTimeout(() => void reload(), ms));
    return () => timers.forEach(clearTimeout);
  }, [paymentResult, orgId, reload]);

  async function resume() {
    if (!orgId) return;
    setResuming(true);
    try {
      await apiFetch(`/v1/orgs/${orgId}/billing/resume`, { method: "POST", notify: "Resumed" });
      await reload();
      notifyBillingChanged();
    } catch (e) {
      toast.error(messageOf(e, "Couldn't resume."));
    } finally {
      setResuming(false);
    }
  }

  if (failed && !billing) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-destructive-ink" role="alert">
          Couldn&apos;t load your plan.
        </p>
        <Button size="sm" variant="outline" onClick={() => void reload()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!orgId || !billing) return <PageSkeleton label="Loading your plan" />;

  const total = billing.balance + billing.sentInPeriod;
  const usedPct = total > 0 ? Math.min(100, Math.round((billing.sentInPeriod / total) * 100)) : 0;
  const left = daysLeft(billing.periodEnd);
  const canResume = billing.held && (billing.unlimited || (billing.balance > 0 && left > 0));

  return (
    <div className="compact-settings flex w-full max-w-4xl flex-col gap-4">
      <div className="top" style={{ marginBottom: 0 }}>
        <div>
          <PageTitle icon={CreditCard}>Billing</PageTitle>
          <p>Your plan and how much of it is left.</p>
        </div>
      </div>

      {billing.block && (
        <section className="panel border-[var(--warn-ink)]/40" role="status">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warn-ink)]" aria-hidden="true" />
              <div>
                <p className="font-semibold">{blockMessage(billing.block)}</p>
                <p className="hint">
                  {canResume
                    ? "Nothing already queued was lost. Resume to send it now."
                    : "Everything that was due is kept where it is. Choose a plan below, then resume."}
                </p>
              </div>
            </div>
            {billing.canManage && canResume && (
              <Button size="sm" onClick={resume} disabled={resuming}>
                {resuming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Resume
              </Button>
            )}
          </div>
        </section>
      )}

      <section className="panel">
        <div className="section-head">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2>Your plan</h2>
            {billing.plan && <Badge variant={billing.plan.isTrial ? "outline" : "success"}>{billing.plan.name}</Badge>}
            {billing.unlimited && <Badge variant="default">Unlimited</Badge>}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <div className="text-xs text-muted-foreground">Credits left</div>
            <div className="text-2xl font-semibold tabular-nums">{billing.unlimited ? "No limit" : billing.balance.toLocaleString("en-IN")}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Sent this period</div>
            <div className="text-2xl font-semibold tabular-nums">{billing.sentInPeriod.toLocaleString("en-IN")}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{left > 0 ? "Plan ends" : "Plan ended"}</div>
            <div className="text-2xl font-semibold">{formatDate(billing.periodEnd)}</div>
            <div className={cn("text-xs", left > 0 ? "text-muted-foreground" : "text-[var(--warn-ink)]")}>{left > 0 ? `${left} day${left === 1 ? "" : "s"} left` : "Renew or upgrade to keep sending"}</div>
          </div>
        </div>
        {!billing.unlimited && (
          <div className="mt-3" aria-label={`${usedPct}% of this period's credits used`}>
            <div className="h-2 overflow-hidden rounded-full bg-subtle">
              <div className={cn("h-full rounded-full", usedPct >= 90 ? "bg-[var(--warn-ink)]" : "bg-primary")} style={{ width: `${usedPct}%` }} />
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="section-head">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h2>Upgrade or renew</h2>
            <span className="text-xs text-muted-foreground">The plan&apos;s credits are added to the ones you have left</span>
          </div>
        </div>
        {billing.plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">No plans are on offer right now.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {billing.plans.map((p) => (
              <div key={p.id} className={cn("flex flex-col gap-2 rounded-lg border border-border p-3", billing.plan?.id === p.id && "ring-1 ring-primary")}>
                <div className="flex items-center gap-2 text-sm font-semibold">
                  {p.name}
                  {billing.plan?.id === p.id && <Badge variant="outline">Current</Badge>}
                </div>
                <div className="text-2xl font-semibold tabular-nums">{formatInr(p.priceInr)}</div>
                <p className="hint">
                  {p.messageLimit.toLocaleString("en-IN")} credits, valid for {p.durationDays} days
                </p>
                <Button size="sm" className="mt-auto" disabled={!billing.canManage || !billing.paymentsAvailable} onClick={() => setBuying(p)}>
                  {billing.plan?.id === p.id ? "Renew" : billing.plan?.isTrial ? "Choose" : "Switch to"} {p.name}
                </Button>
              </div>
            ))}
          </div>
        )}
        {!billing.canManage && <p className="hint mt-2">Only an owner or admin of the organization can change the plan.</p>}
        {billing.canManage && !billing.paymentsAvailable && <p className="hint mt-2">Online payment isn&apos;t available yet. Please contact support to change your plan.</p>}
      </section>

      {billing.canManage && billing.orders.length > 0 && (
        <section className="panel">
          <div className="section-head">
            <h2>Recent payments</h2>
          </div>
          <ul className="divide-y divide-border text-sm">
            {billing.orders.map((o) => (
              <li key={o.txnid} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  {o.planName} <span className="text-muted-foreground">· {formatDate(o.createdAt)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatInr(o.amountInr)}</span>
                  {o.status === "paid" ? (
                    <Badge variant="success">
                      <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                      Paid
                    </Badge>
                  ) : (
                    <Badge variant="outline">{o.status === "created" ? "Not completed" : o.status === "mismatch" ? "Needs review" : "Failed"}</Badge>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <CheckoutDialog orgId={orgId} plan={buying} onClose={() => setBuying(null)} />
    </div>
  );
}

function CheckoutDialog({ orgId, plan, onClose }: { orgId: string; plan: PlanInfo | null; onClose: () => void }) {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^(\+\d{1,4}[- ]?)?\d{5,15}$/.test(phone.trim());

  async function pay() {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ url: string }>(`/v1/orgs/${orgId}/billing/checkout`, { method: "POST", body: JSON.stringify({ planId: plan.id, phone: phone.trim() }), notify: false });
      window.location.href = res.url; // Easebuzz's own payment page
    } catch (e) {
      setError(messageOf(e, "Couldn't start the payment."));
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!plan} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{plan ? `${plan.name}: ${formatInr(plan.priceInr)}` : "Pay"}</DialogTitle>
          <DialogDescription>
            {plan ? `${plan.messageLimit.toLocaleString("en-IN")} credits, valid for ${plan.durationDays} days. You'll pay on Easebuzz's secure page; we never see your card details.` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pay-phone">Phone number for the receipt</Label>
          <Input id="pay-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" />
          {error && (
            <p className="text-sm text-destructive-ink" role="alert">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={pay} disabled={!valid || busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Continue to payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
