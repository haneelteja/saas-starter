"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, X, XCircle } from "lucide-react";
import { dismissToast, subscribeToasts, type Toast } from "@/lib/toast";

/** Renders the app-wide toast stack (bottom-right). Mounted once in the root
 * layout; fed by lib/toast.ts, which apiFetch calls after every mutation. */
export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => subscribeToasts(setItems), []);

  return (
    <div
      aria-live="polite"
      role="status"
      className="toaster"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        maxWidth: "calc(100vw - 32px)",
        pointerEvents: "none",
      }}
    >
      {items.map((t) => {
        const isError = t.kind === "error";
        const Icon = isError ? XCircle : CheckCircle2;
        return (
          <div
            key={t.id}
            style={{
              pointerEvents: "auto",
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "10px 12px",
              borderRadius: 8,
              background: "var(--panel)",
              color: "var(--ink)",
              border: "1px solid var(--line-strong)",
              boxShadow: "var(--shadow-md)",
              fontSize: 13,
              lineHeight: 1.4,
            }}
          >
            <Icon size={18} style={{ flexShrink: 0, marginTop: 1, color: isError ? "var(--bad)" : "var(--ok)" }} />
            <span style={{ flex: 1, wordBreak: "break-word" }}>{t.message}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismissToast(t.id)}
              style={{ background: "none", border: 0, padding: 0, cursor: "pointer", color: "var(--muted)", flexShrink: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
