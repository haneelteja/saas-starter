"use client";
import { useState } from "react";
import Link from "next/link";
import { Loader2, Send } from "lucide-react";
import { useWorkspace } from "@/components/WorkspaceProvider";
import { apiFetch, ApiError } from "@/lib/apiClient";
import { notifyBillingChanged } from "@/lib/useBilling";
import { PageTitle } from "@/components/PageTitle";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

/**
 * An example feature, end to end: this page, the API route it calls (apps/api/src/routes/askAi.ts) and the plan
 * credit it uses. Copy it as the pattern for your own pages, then delete it (and its nav entry in lib/nav.ts).
 */
export default function AskAiPage() {
  const { pid, project } = useWorkspace();
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; billing: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask() {
    if (!pid || !prompt.trim()) return;
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      const res = await apiFetch<{ answer: string }>(`/v1/projects/${pid}/ai/ask`, { method: "POST", body: JSON.stringify({ prompt }), notify: false });
      setAnswer(res.answer);
    } catch (e) {
      // 402: the plan is used up, ended or on hold. The message says which, and Billing is where it is fixed.
      setError({ message: e instanceof Error ? e.message : "Something went wrong. Please try again.", billing: e instanceof ApiError && e.status === 402 });
    } finally {
      setBusy(false);
      notifyBillingChanged(); // the credit count and any notice update at once
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <div className="page-head flex flex-col gap-1">
        <PageTitle>Ask AI</PageTitle>
        <p className="text-sm text-muted-foreground">An example feature. Each question uses one credit from your plan and your own AI provider key{project ? ` in ${project.name}` : ""}.</p>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-3 p-5">
          <label htmlFor="ask-prompt" className="text-sm font-medium text-foreground">
            Your question
          </label>
          <Textarea id="ask-prompt" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={4000} placeholder="Ask anything" />
          <div>
            <Button onClick={ask} disabled={busy || !pid || !prompt.trim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Ask
            </Button>
          </div>
        </CardContent>
      </Card>
      {error && (
        <p className="text-sm text-destructive-ink" role="alert">
          {error.message}{" "}
          {error.billing && (
            <Link href="/billing" className="font-medium underline underline-offset-4">
              Open Billing
            </Link>
          )}
        </p>
      )}
      {answer && (
        <Card>
          <CardContent className="whitespace-pre-wrap p-5 text-sm text-foreground" aria-live="polite">
            {answer}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
