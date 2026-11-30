// Hand-written row types mirroring supabase/migrations/0001_baseline.sql. Keep them in step when you change the schema
// (or replace them with the output of `supabase gen types typescript`).

export type MembershipRole = "owner" | "admin" | "viewer" | "project_viewer";

export interface OrganizationRow {
  id: string;
  name: string;
  created_at: string;
}

export type InviteStatus = "pending" | "accepted" | "revoked" | "expired";

export interface InviteRow {
  id: string;
  org_id: string;
  email: string;
  role: MembershipRole;
  invited_by: string | null;
  project_ids: string[] | null;
  token_hash: string;
  status: InviteStatus;
  expires_at: string;
  accepted_at: string | null;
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
