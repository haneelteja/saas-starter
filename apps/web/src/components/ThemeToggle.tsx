"use client";
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

type Theme = "system" | "light" | "dark";
const KEY = "app:theme";

function apply(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

/** System / Light / Dark, remembered per browser (the root layout applies it before paint). */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  // Don't apply anything until the stored choice is read (the root layout
  // already applied it before paint), so there's no flash of the OS theme.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      setTheme((localStorage.getItem(KEY) as Theme | null) ?? "system");
    } catch {
      // storage blocked: stay on system
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    apply(theme);
    if (theme !== "system") return;
    const m = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system");
    m.addEventListener("change", onChange);
    return () => m.removeEventListener("change", onChange);
  }, [theme, loaded]);
  const choose = (t: Theme) => {
    setTheme(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      // storage blocked: applies for this visit
    }
  };
  const opts: { t: Theme; label: string; Icon: typeof Sun }[] = [
    { t: "system", label: "System theme", Icon: Monitor },
    { t: "light", label: "Light theme", Icon: Sun },
    { t: "dark", label: "Dark theme", Icon: Moon },
  ];
  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-md bg-subtle p-0.5 ring-1 ring-border">
      {opts.map(({ t, label, Icon }) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          aria-label={label}
          title={label}
          onClick={() => choose(t)}
          className={cn(
            "inline-flex h-7 w-8 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            theme === t ? "bg-card text-primary-ink shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}
