"use client";

/**
 * Pinned "Unsaved changes" bar: one Save and one Discard for everything
 * edited on the page. Render it only while something is dirty; it also adds
 * a spacer so the bar never covers the last field.
 */
export function UnsavedBar({
  onSave,
  onDiscard,
  saving,
  saveLabel = "Save changes",
  note = "Nothing changes until you save.",
  error,
  blockedReason,
}: {
  onSave: () => void;
  onDiscard: () => void;
  saving?: boolean;
  saveLabel?: string;
  note?: string;
  error?: string | null;
  /** Something must be fixed before saving (e.g. an invalid email); disables Save and says why. */
  blockedReason?: string;
}) {
  return (
    <>
      <div aria-hidden="true" style={{ height: 80 }} />
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex justify-center px-4 pb-3 lg:bottom-0 lg:left-64 lg:pb-4">
        <div
          className="pointer-events-auto flex w-full max-w-3xl flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-[var(--side)] px-4 py-3 text-white shadow-[var(--shadow-lg)]"
          role="region"
          aria-label="Unsaved changes"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Unsaved changes
          </span>
          <span className="hidden text-xs text-slate-300 sm:inline">{note}</span>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              disabled={saving}
              className="rounded-md border border-white/20 px-3 py-1.5 text-sm font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-50"
              onClick={onDiscard}
            >
              Discard
            </button>
            <button type="button" className="btn primary small" onClick={onSave} disabled={saving || !!blockedReason} title={blockedReason}>
              {saving ? "Saving…" : saveLabel}
            </button>
          </div>
          {blockedReason && !error && <p className="w-full text-xs text-amber-200">{blockedReason} to save.</p>}
          {error && <p className="w-full text-xs text-rose-300">{error}</p>}
        </div>
      </div>
    </>
  );
}
