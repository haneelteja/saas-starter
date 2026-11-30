/**
 * The email an organization's owner gets when a connection stops working.
 * Pure (no I/O) so it can be tested; connectionAlerts.ts sends it.
 */

import { fillPlaceholders } from "@app/db";
import { appName } from "./appInfo.js";

export interface BrokenConnection {
  kind: string;
  provider: string;
  accountLabel: string | null;
  reason: string | null;
}

/** What each kind of integration is called. Add your own kinds (and providers below) as you add integrations. */
const KIND_LABEL: Record<string, string> = {
  ai: "AI",
};

const PROVIDER_LABEL: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Gemini",
  openrouter: "OpenRouter",
};

/** What stops working, in the owner's terms. */
const EFFECT: Record<string, string> = {
  ai: "AI features will not work until it is reconnected.",
};

export function providerLabel(provider: string): string {
  return PROVIDER_LABEL[provider] ?? provider;
}

/** "Gmail (me@x.com)", or just "OpenAI" when there is no account name worth adding. */
export function connectionTitle(c: BrokenConnection): string {
  const provider = providerLabel(c.provider);
  const account = (c.accountLabel ?? "").trim();
  if (!account || account.toLowerCase() === provider.toLowerCase()) return provider;
  return `${provider} (${account})`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function shortReason(reason: string | null): string {
  const r = (reason ?? "").replace(/\s+/g, " ").trim();
  if (!r) return "The provider rejected the saved credentials.";
  return r.length > 300 ? `${r.slice(0, 297)}...` : r;
}

export function buildConnectionAlertEmail(opts: { orgName: string; connections: BrokenConnection[]; openUrl?: string | null; wording?: { subject: string; body: string | null } | null }): {
  subject: string;
  html: string;
  text: string;
} {
  const { orgName, connections, openUrl, wording } = opts;
  const one = connections.length === 1;
  // Wording a platform admin has changed in the platform console; {{org}}, {{count}} and {{provider}} are filled in.
  const vars = { org: orgName, count: String(connections.length), provider: providerLabel(connections[0].provider) };
  const subject = wording?.subject
    ? fillPlaceholders(wording.subject, vars)
    : one
      ? `${appName()}: your ${providerLabel(connections[0].provider)} connection needs reconnecting`
      : `${appName()}: ${connections.length} connections need reconnecting (${orgName})`;

  const how = wording?.body
    ? fillPlaceholders(wording.body, vars)
    : "To fix it: open Organization in ${appName()}, find the connection under Connections, and connect it again (sign in to the same account, or paste a new key). You can use Test to confirm it works.";
  const footer = `You're getting this because you're an owner of ${orgName} on ${appName()}. We email once per problem, not again each hour.`;

  const text = [
    one ? "A connection in ${appName()} has stopped working." : `${connections.length} connections in ${appName()} have stopped working.`,
    "",
    ...connections.flatMap((c) => [
      `${KIND_LABEL[c.kind] ?? c.kind}: ${connectionTitle(c)}`,
      `What happened: ${shortReason(c.reason)}`,
      `What this affects: ${EFFECT[c.kind] ?? "Anything that uses it is paused until it's reconnected."}`,
      "",
    ]),
    how,
    openUrl ? `Open Organization: ${openUrl}` : "",
    "",
    footer,
  ]
    .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
    .join("\n");

  const cards = connections
    .map(
      (c) => `
      <div style="border:1px solid #e3e6ee;border-radius:10px;padding:14px 16px;margin:0 0 12px">
        <div style="font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#556377">${escapeHtml(KIND_LABEL[c.kind] ?? c.kind)}</div>
        <div style="font-size:16px;font-weight:600;color:#172033;margin:2px 0 8px">${escapeHtml(connectionTitle(c))}</div>
        <div style="font-size:14px;color:#172033"><b>What happened:</b> ${escapeHtml(shortReason(c.reason))}</div>
        <div style="font-size:14px;color:#172033;margin-top:4px"><b>What this affects:</b> ${escapeHtml(EFFECT[c.kind] ?? "Anything that uses it is paused until it's reconnected.")}</div>
      </div>`
    )
    .join("");

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px">
    <h1 style="margin:0 0 6px;font-size:20px;line-height:1.3;color:#172033">${
      one ? "A connection has stopped working" : `${connections.length} connections have stopped working`
    }</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#556377">${escapeHtml(orgName)} on ${escapeHtml(appName())}</p>
    ${cards}
    <p style="margin:16px 0;font-size:14px;line-height:1.5;color:#172033">${escapeHtml(how)}</p>
    ${
      openUrl
        ? `<p style="margin:0 0 20px"><a href="${escapeHtml(openUrl)}" style="display:inline-block;background:#5b4fd6;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px">Open Organization</a></p>`
        : ""
    }
    <p style="margin:0;font-size:12px;line-height:1.5;color:#556377">${escapeHtml(footer)}</p>
  </div></body></html>`;

  return { subject, html, text };
}
