// Mirrors packages/db/src/database.types.ts: duplicated (not imported) so apps/web never pulls the
// service-role-capable @app/db client into the browser bundle.

export type MembershipRole = "owner" | "admin" | "viewer" | "project_viewer";

export interface OrganizationRow {
  id: string;
  name: string;
  created_at: string;
}

export interface MemberRow {
  id: string;
  org_id: string;
  user_id: string;
  role: MembershipRole;
  created_at: string;
  email: string | null;
}

export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

export interface InviteRow {
  id: string;
  org_id: string;
  email: string;
  role: MembershipRole;
  status: InviteStatus;
  expires_at: string;
  created_at: string;
}

/** A workspace inside an organization: the unit your own features hang off (add `project_id` to your tables). */
export interface ProjectRow {
  id: string;
  org_id: string;
  name: string;
  brand: string | null;
  website: string | null;
  accent: string | null;
  created_at: string;
  updated_at: string;
}

export type ConnectionStatus = "connected" | "needs_reconnect" | "disconnected";

export interface ConnectionRow {
  id: string;
  org_id: string;
  /** Today only "ai". Add your own kinds (and their providers) as you add integrations. */
  kind: "ai";
  provider: string;
  account_label: string | null;
  /** Masked API key ("sk-or-v1-…a1b2"), from the list endpoint only. */
  key_hint?: string | null;
  /** The chosen model, null = the provider's default. */
  model?: string | null;
  /** The provider account's email, typed in by an admin for reference. */
  account_email?: string | null;
  connected_by_email: string | null;
  status: ConnectionStatus;
  needs_reconnect_reason: string | null;
  created_at: string;
  updated_at: string;
}
