"use client";
import { Component, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { logError, messageOf } from "@/lib/logger";
import { toast } from "@/lib/toast";

interface Props {
  /** Names the part of the screen in the console (e.g. "LeadDrawer"), so a log line says where it broke. */
  name: string;
  children: ReactNode;
  /** What to show instead; defaults to a small friendly notice with a retry. */
  fallback?: (reset: () => void) => ReactNode;
  /** For windows and drawers: show nothing in place and tell the person with a short message. */
  quiet?: boolean;
}

/**
 * Keeps a crash inside one part of a screen (a drawer, a chart, a dialog) from taking the whole page down.
 * Logs the error with the component stack for developers; people only see a short, friendly notice.
 * Page-level and app-level crashes are caught by (dashboard)/error.tsx and global-error.tsx.
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logError({ source: "component", module: this.props.name, functionName: "render", message: messageOf(error), error, componentStack: info.componentStack ?? undefined });
    if (this.props.quiet) toast.error("That window could not be opened. Please try again.");
  }

  reset = () => this.setState({ failed: false });

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.quiet) return null;
    if (this.props.fallback) return this.props.fallback(this.reset);
    return (
      <div role="alert" className="flex items-center gap-3 rounded-xl border border-border bg-subtle p-4 text-sm">
        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive-ink" aria-hidden="true" />
        <span className="flex-1 text-muted-foreground">This part could not be shown. The rest of the page still works.</span>
        <button type="button" className="font-medium text-primary-ink underline underline-offset-4" onClick={this.reset}>
          Try again
        </button>
      </div>
    );
  }
}

/** A window or drawer that cannot crash the page it opens on (a crash logs, shows a short message and closes it). */
export function guardedDialog<P extends object>(Inner: ComponentType<P>, name: string): ComponentType<P> {
  function Guarded(props: P) {
    return (
      <ErrorBoundary name={name} quiet>
        <Inner {...props} />
      </ErrorBoundary>
    );
  }
  Guarded.displayName = `Guarded(${name})`;
  return Guarded;
}
