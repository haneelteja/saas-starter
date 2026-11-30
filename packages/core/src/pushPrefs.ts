/**
 * What a person wants alerts for. Shared by the API (saving and reading them) and the worker (deciding who gets an
 * alert), so both read the same rules.
 */
export interface PushPrefs {
  /** Alerts about your own product's events (add the sending code for them in apps/worker). */
  updates: boolean;
  /** Alerts when usage has stopped (plan used up or ended, or put on hold). */
  attention: boolean;
  /** Leave names and details out of the alert, so they are not readable on a lock screen. */
  hideDetails: boolean;
  /** Projects this person does not want alerts for. */
  mutedProjectIds: string[];
}

export const DEFAULT_PUSH_PREFS: PushPrefs = { updates: true, attention: true, hideDetails: false, mutedProjectIds: [] };

/** The kinds of alert. "attention" is about the whole organization (usage stopped), not one project. */
export type PushAlertType = "updates" | "attention";

/** A stored row (snake_case, maybe missing) as preferences, filling anything absent with the defaults. */
export function prefsFromRow(row: { updates?: boolean | null; attention?: boolean | null; hide_details?: boolean | null; muted_project_ids?: string[] | null } | null | undefined): PushPrefs {
  if (!row) return { ...DEFAULT_PUSH_PREFS, mutedProjectIds: [] };
  return {
    updates: row.updates ?? DEFAULT_PUSH_PREFS.updates,
    attention: row.attention ?? DEFAULT_PUSH_PREFS.attention,
    hideDetails: row.hide_details ?? DEFAULT_PUSH_PREFS.hideDetails,
    mutedProjectIds: [...(row.muted_project_ids ?? [])],
  };
}

/** Whether this person wants an alert of this kind for this project. */
export function wantsAlert(prefs: PushPrefs, type: PushAlertType, projectId: string): boolean {
  if (type === "attention") return prefs.attention;
  if (prefs.mutedProjectIds.includes(projectId)) return false;
  return prefs.updates;
}
