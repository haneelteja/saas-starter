/**
 * Tiny app-wide toast store — no provider/context needed, so it can be called
 * from anywhere (including apiFetch, which isn't a component). <Toaster/> in
 * the root layout subscribes and renders.
 *
 * Identical messages already on screen are merged (timer restarted) rather
 * than stacked, so a loop of N requests (bulk deletes, multi-file uploads)
 * shows one "Deleted" instead of N.
 */
export type ToastKind = "success" | "error";
export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

type Listener = (toasts: Toast[]) => void;

let toasts: Toast[] = [];
let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l(toasts);
}

export function dismissToast(id: number) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
  toasts = toasts.filter((x) => x.id !== id);
  emit();
}

function schedule(id: number, kind: ToastKind) {
  const prev = timers.get(id);
  if (prev) clearTimeout(prev);
  timers.set(id, setTimeout(() => dismissToast(id), kind === "error" ? 7000 : 3500));
}

export function showToast(kind: ToastKind, message: string) {
  if (typeof window === "undefined" || !message) return;
  const existing = toasts.find((t) => t.kind === kind && t.message === message);
  if (existing) {
    schedule(existing.id, kind);
    return;
  }
  const t: Toast = { id: nextId++, kind, message };
  toasts = [...toasts, t].slice(-4);
  schedule(t.id, kind);
  emit();
}

export const toast = {
  success: (message: string) => showToast("success", message),
  error: (message: string) => showToast("error", message),
};

export function subscribeToasts(l: Listener): () => void {
  listeners.add(l);
  l(toasts);
  return () => {
    listeners.delete(l);
  };
}
