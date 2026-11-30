import { sendNotification } from "web-push";

/**
 * Web Push (alerts on a phone or desktop). The server signs each message with a VAPID key pair; the browser's push
 * service (Google, Mozilla, Apple, Microsoft) delivers it. Keys come from the environment:
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   (generate once with `npx web-push generate-vapid-keys`)
 *   VAPID_SUBJECT                         (optional; a https:// or mailto: address push services can contact; defaults to WEB_PUBLIC_URL)
 */
export interface PushSubscriptionLike {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushPayload {
  title: string;
  body: string;
  /** Where a tap goes, relative to the site (e.g. "/contacts?lead=…"). */
  url?: string;
  /** Messages with the same tag replace each other on the device. */
  tag?: string;
}

export function webPushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

export function webPushConfigured(): boolean {
  return !!(process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim());
}

/** Hosts of the real push services. The server posts to whatever address a browser gives it, so only these are accepted. */
const PUSH_HOST_SUFFIXES = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:" || u.port || u.username || u.password) return false;
    return PUSH_HOST_SUFFIXES.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function subject(): string {
  const s = process.env.VAPID_SUBJECT?.trim() || process.env.WEB_PUBLIC_URL?.trim();
  return s && /^(https:\/\/|mailto:)/.test(s) ? s : "https://localhost";
}

export type PushResult = { ok: true } | { ok: false; gone: boolean; status?: number; message: string };

/**
 * Sends one alert. `gone` means the device unsubscribed or the subscription expired (404/410), so the caller should
 * forget it. Never throws.
 */
export async function sendWebPush(sub: PushSubscriptionLike, payload: PushPayload): Promise<PushResult> {
  if (!webPushConfigured()) return { ok: false, gone: false, message: "Web Push is not configured (VAPID keys missing)." };
  if (!isAllowedPushEndpoint(sub.endpoint)) return { ok: false, gone: true, message: "Not a push service address." };
  try {
    await sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), {
      vapidDetails: { subject: subject(), publicKey: process.env.VAPID_PUBLIC_KEY!.trim(), privateKey: process.env.VAPID_PRIVATE_KEY!.trim() },
      TTL: 60 * 60 * 24,
      urgency: "normal",
      timeout: 10_000,
    });
    return { ok: true };
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    return { ok: false, gone: status === 404 || status === 410, status, message: err instanceof Error ? err.message : String(err) };
  }
}
