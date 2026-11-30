"use client";
import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { providerInfo } from "@/lib/providerCatalog";

export interface AiModelOption {
  id: string;
  name: string;
  /** USD per million tokens; negative means the price varies (router models). */
  promptPerMillion?: number;
  completionPerMillion?: number;
  contextLength?: number;
}

/** 128000 -> "128K", 1048576 -> "1M". */
function formatContext(tokens: number): string {
  if (tokens >= 1_000_000) return `${+(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return String(tokens);
}

function formatPrice(perMillion: number): string {
  if (perMillion === 0) return "$0";
  if (perMillion < 0.01) return `$${perMillion.toFixed(3)}`;
  return `$${perMillion < 10 ? perMillion.toFixed(2) : perMillion.toFixed(0)}`;
}

/** "$0.15 in / $0.60 out per 1M tokens", "Free", "Price varies", or null when unpublished. */
function modelPrice(m: AiModelOption): string | null {
  if (m.promptPerMillion === undefined) return null;
  const out = m.completionPerMillion ?? 0;
  if (m.promptPerMillion < 0 || out < 0) return "Price varies";
  if (m.promptPerMillion === 0 && out === 0) return "Free";
  return `${formatPrice(m.promptPerMillion)} in / ${formatPrice(out)} out per 1M tokens`;
}

/** The model an AI adapter uses when none is set: the catalog's placeholder
 * for the model field (openai/gpt-4o-mini for OpenRouter). */
export function defaultModelFor(provider: string): string {
  return providerInfo(provider)?.fields.find((f) => f.key === "model")?.placeholder ?? "";
}

/** Dropdown or free text: pick from the provider's list, or type any model ID. */
export function ModelPicker({
  id,
  value,
  onChange,
  models,
  loading,
  error,
  providerLabel,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  models: AiModelOption[];
  loading: boolean;
  error: string | null;
  providerLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // Opened from the arrow: the whole list. Opened by typing: filtered by the text.
  const [showAll, setShowAll] = useState(false);
  const q = showAll ? "" : value.trim().toLowerCase();
  const list = models.filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)).slice(0, 300);
  const unknown = !!value.trim() && models.length > 0 && !models.some((m) => m.id === value.trim());

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <Input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          autoComplete="off"
          spellCheck={false}
          className="pr-9 font-mono text-sm"
          placeholder="Pick from the list or type a model ID"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setShowAll(false);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        />
        <button
          type="button"
          aria-label="Show all models"
          className="absolute inset-y-0 right-0 flex items-center px-2.5 text-muted-foreground hover:text-foreground"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (open && showAll) return setOpen(false);
            setShowAll(true);
            setOpen(true);
            inputRef.current?.focus();
          }}
        >
          <ChevronDown className="h-4 w-4" />
        </button>
        {open && list.length > 0 && (
          <ul id={`${id}-list`} role="listbox" className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-md border border-border bg-popover p-1 shadow-md">
            {list.map((m) => (
              <li key={m.id} role="option" aria-selected={m.id === value}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(m.id);
                    setOpen(false);
                    setShowAll(false);
                  }}
                  className={`flex w-full flex-col items-start gap-0.5 rounded px-2 py-1.5 text-left hover:bg-muted ${m.id === value ? "bg-muted" : ""}`}
                >
                  <span className="flex w-full items-baseline justify-between gap-3">
                    <span className="truncate font-mono text-xs text-foreground">{m.id}</span>
                    {m.contextLength ? (
                      <span className="shrink-0 rounded bg-muted px-1.5 text-xs tabular-nums text-muted-foreground" title={`${m.contextLength.toLocaleString()} tokens of context`}>
                        {formatContext(m.contextLength)} context
                      </span>
                    ) : null}
                  </span>
                  {(m.name !== m.id || modelPrice(m)) && (
                    <span className="flex w-full items-baseline justify-between gap-3 text-xs text-muted-foreground">
                      <span className="truncate">{m.name !== m.id ? m.name : ""}</span>
                      {modelPrice(m) && (
                        <span className={`shrink-0 tabular-nums ${modelPrice(m) === "Free" ? "text-success-ink" : ""}`}>{modelPrice(m)}</span>
                      )}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {loading
          ? "Loading models…"
          : error
            ? `Couldn't load the model list (${error}). You can still type a model ID.`
            : models.length
              ? `${models.length} ${providerLabel} models. Use the arrow to browse, or type to search.`
              : "Type a model ID. The list appears once the API key is entered."}
      </p>
      {(() => {
        const selected = models.find((m) => m.id === value.trim());
        if (!selected) return null;
        const parts = [selected.contextLength ? `${formatContext(selected.contextLength)} context` : null, modelPrice(selected)].filter(Boolean);
        return parts.length ? <p className="text-xs font-medium tabular-nums text-foreground">Selected: {parts.join(" · ")}</p> : null;
      })()}
      {unknown && <p className="text-xs text-amber-700 dark:text-amber-400">This ID isn&apos;t in {providerLabel}&apos;s list. Check it before saving.</p>}
    </div>
  );
}
