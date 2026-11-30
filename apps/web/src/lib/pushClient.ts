import { apiFetch } from "@/lib/apiClient";

/** What the alerts switch on this device can show. */
export type PushState =
  | { kind: "unsupported"; reason: "browser" | "install-first" }
  | { kind: "blocked" }
  | { kind: "off" }
  | { kind: "on" };

function isIos(): boolean {
  return typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isInstalled(): boolean {
  return typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
}

/** The browser's own check for whether it can do this at all. */
export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** The public key arrives as base64url text; the browser wants bytes. */
export function urlBase64ToBytes(base64: string): Uint8Array {
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  return existing ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => navigator.serviceWorker.ready));
}

export async function currentPushState(): Promise<PushState> {
  if (!pushSupported()) {
    // iPhones only allow alerts for an app added to the Home screen.
    return { kind: "unsupported", reason: isIos() && !isInstalled() ? "install-first" : "browser" };
  }
  if (Notification.permission === "denied") return { kind: "blocked" };
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (!sub || Notification.permission !== "granted") return { kind: "off" };
    // The server may have dropped this device (the push service said it is gone): then alerts are not really on.
    const mine = await apiFetch<{ endpoint: string }[]>("/v1/push/subscriptions").catch(() => null);
    return mine && !mine.some((m) => m.endpoint === sub.endpoint) ? { kind: "off" } : { kind: "on" };
  } catch {
    return { kind: "off" };
  }
}

/** Asks permission, subscribes this browser and tells the server. Throws an Error with a readable message on failure. */
export async function enablePush(): Promise<void> {
  const config = await apiFetch<{ enabled: boolean; publicKey: string | null }>("/v1/push/config");
  if (!config.enabled || !config.publicKey) throw new Error("Phone alerts are not set up on this server yet.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Alerts are blocked for this site. Allow notifications in the browser settings, then try again.");
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(config.publicKey) as BufferSource }));
  await apiFetch("/v1/push/subscriptions", { method: "POST", body: JSON.stringify(sub.toJSON()), notify: false });
}

/** Turns alerts off on this device: tells the server first, then drops the browser's subscription. */
export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await apiFetch("/v1/push/subscriptions", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }), notify: false });
  await sub.unsubscribe();
}

export async function sendTestPush(): Promise<void> {
  await apiFetch("/v1/push/test", { method: "POST", notify: "Test alert sent. It should arrive in a moment." });
}

// "Install app": Chrome offers the install through an event that has to be caught early and kept.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferredInstall: InstallEvent | null = null;
const installListeners = new Set<() => void>();

export function captureInstallPrompt(): () => void {
  const onPrompt = (e: Event) => {
    e.preventDefault();
    deferredInstall = e as InstallEvent;
    installListeners.forEach((l) => l());
  };
  const onInstalled = () => {
    deferredInstall = null;
    installListeners.forEach((l) => l());
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

export function canInstall(): boolean {
  return deferredInstall !== null;
}

export function onInstallAvailabilityChange(listener: () => void): () => void {
  installListeners.add(listener);
  return () => installListeners.delete(listener);
}

export async function promptInstall(): Promise<void> {
  const e = deferredInstall;
  if (!e) return;
  await e.prompt();
  await e.userChoice;
  deferredInstall = null;
  installListeners.forEach((l) => l());
}
