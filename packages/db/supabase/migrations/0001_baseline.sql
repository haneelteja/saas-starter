-- Baseline: organizations, members and roles, projects (workspaces), invites, the platform administrator list,
-- and the integrations (provider connections) an organization saves with its own keys.
--
-- Run on a fresh Supabase project. Everything that reads or writes these tables as a signed-in person goes through
-- the row-level security policies below; the API uses the service role only for work no person could do for
-- themselves (accepting an invite, creating an organization, platform administration).

create extension if not exists "pgcrypto";

-- ---------- enums ----------
create type membership_role as enum ('owner', 'admin', 'viewer', 'project_viewer');
create type connection_kind as enum ('ai');
create type connection_status as enum ('connected', 'needs_reconnect', 'disconnected');
create type invite_status as enum ('pending', 'accepted', 'revoked', 'expired');

-- ---------- helper ----------
create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ---------- organizations and members ----------
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role membership_role not null default 'viewer',
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);

-- ---------- projects: a workspace inside an organization (add project_id to your own tables) ----------
create table projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null,
  brand text,
  website text,
  accent text default '#3d1a5c',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger trg_projects_updated_at before update on projects for each row execute function set_updated_at();

-- Scopes a project_viewer membership down to specific projects; irrelevant for other roles.
create table project_client_access (
  membership_id uuid not null references memberships(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  primary key (membership_id, project_id)
);

-- ---------- platform administrators: operators of this deployment (not an organization role) ----------
-- Managed with the service role or SQL only. Add yourself:
--   insert into platform_admins (user_id) select id from auth.users where email = 'you@example.com';
create table platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------- invites ----------
create table invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  email text not null,
  role membership_role not null,
  invited_by uuid references auth.users(id) on delete set null,
  -- Only a hash of the invite token is stored, never the token itself.
  token_hash text not null unique,
  status invite_status not null default 'pending',
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  project_ids uuid[],
  created_at timestamptz not null default now()
);
create index invites_org_idx on invites (org_id);
create index invites_email_idx on invites (lower(email));

-- ---------- integrations (organization-level; shared by every project) ----------
create table provider_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  kind connection_kind not null,
  provider text not null,
  account_label text,
  connected_by_email text,
  status connection_status not null default 'disconnected',
  -- AES-256-GCM envelope ciphertext; never selected into API responses.
  encrypted_credentials bytea,
  encryption_iv bytea,
  encryption_tag bytea,
  encrypted_dek bytea,
  dek_iv bytea,
  dek_tag bytea,
  needs_reconnect_reason text,
  -- The hourly health check (apps/worker): consecutive failed checks, and when it last looked.
  health_failures int not null default 0,
  last_health_check_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index provider_connections_org_idx on provider_connections (org_id);
create trigger trg_provider_connections_updated_at before update on provider_connections for each row execute function set_updated_at();

-- ---------- access helpers (used by the policies; security definer so they can read the tables they guard) ----------
-- Can the current user administer organization-level things (connections, billing, members)?
create or replace function can_admin_org(p_org_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m
    where m.org_id = p_org_id and m.user_id = auth.uid() and m.role in ('owner', 'admin')
  );
$$;

-- Can the current user see this project? Every role, except a project_viewer who was not given this project.
create or replace function can_read_project(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects p
    join memberships m on m.org_id = p.org_id and m.user_id = auth.uid()
    where p.id = p_project_id
      and (
        m.role <> 'project_viewer'
        or exists (select 1 from project_client_access pca where pca.membership_id = m.id and pca.project_id = p.id)
      )
  );
$$;

-- Can the current user change this project and what hangs off it? Owners and admins.
create or replace function can_write_project(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects p
    join memberships m on m.org_id = p.org_id and m.user_id = auth.uid()
    where p.id = p_project_id and m.role in ('owner', 'admin')
  );
$$;

create or replace function is_platform_admin()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;

-- An invite may only name projects of its own organization.
create or replace function invite_projects_in_org(p_org_id uuid, p_project_ids uuid[])
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(bool_and(exists (select 1 from projects p where p.id = pid and p.org_id = p_org_id)), true)
  from unnest(coalesce(p_project_ids, '{}'::uuid[])) as pid;
$$;

revoke execute on function can_read_project(uuid) from public, anon;
grant execute on function can_read_project(uuid) to authenticated, service_role;
revoke execute on function can_write_project(uuid) from public, anon;
grant execute on function can_write_project(uuid) to authenticated, service_role;
revoke execute on function can_admin_org(uuid) from public, anon;
grant execute on function can_admin_org(uuid) to authenticated, service_role;
revoke execute on function is_platform_admin() from public, anon;
grant execute on function is_platform_admin() to authenticated, service_role;
revoke execute on function invite_projects_in_org(uuid, uuid[]) from public, anon;
grant execute on function invite_projects_in_org(uuid, uuid[]) to authenticated, service_role;

-- ---------- row-level security ----------
alter table organizations enable row level security;
alter table memberships enable row level security;
alter table projects enable row level security;
alter table project_client_access enable row level security;
alter table platform_admins enable row level security;
alter table invites enable row level security;
alter table provider_connections enable row level security;

create policy org_select on organizations for select
  using (exists (select 1 from memberships m where m.org_id = organizations.id and m.user_id = auth.uid()));
create policy org_update on organizations for update
  using (can_admin_org(id)) with check (can_admin_org(id));

create policy memberships_select on memberships for select
  using (user_id = auth.uid() or can_admin_org(org_id));
-- An admin can add or change members, but never to (or from) the owner role.
create policy memberships_insert on memberships for insert
  with check (can_admin_org(org_id) and role in ('admin', 'viewer', 'project_viewer'));
create policy memberships_update on memberships for update
  using (can_admin_org(org_id) and role <> 'owner')
  with check (can_admin_org(org_id) and role in ('admin', 'viewer', 'project_viewer'));
create policy memberships_delete on memberships for delete
  using (can_admin_org(org_id) and role <> 'owner');

create policy projects_select on projects for select using (can_read_project(id));
create policy projects_write on projects for insert with check (can_admin_org(org_id));
-- The new row must still belong to an organization the person administers, so a project cannot be moved elsewhere.
create policy projects_update on projects for update using (can_write_project(id)) with check (can_write_project(id) and can_admin_org(org_id));
create policy projects_delete on projects for delete using (can_admin_org(org_id));

create policy pca_select on project_client_access for select
  using (exists (select 1 from memberships m where m.id = membership_id and m.user_id = auth.uid()) or can_write_project(project_id));
create policy pca_write on project_client_access for all
  using (can_write_project(project_id)) with check (can_write_project(project_id));

create policy platform_admins_select_self on platform_admins for select using (user_id = auth.uid());

-- Managing invites is admin-only. Accepting one is done by the API with the service role after it checks the token:
-- the invitee has no access to the organization yet.
create policy invites_select on invites for select using (can_admin_org(org_id));
create policy invites_insert on invites for insert
  with check (can_admin_org(org_id) and role in ('admin', 'viewer', 'project_viewer') and invite_projects_in_org(org_id, project_ids));
create policy invites_update on invites for update
  using (can_admin_org(org_id))
  with check (can_admin_org(org_id) and role in ('admin', 'viewer', 'project_viewer') and invite_projects_in_org(org_id, project_ids));

-- Connections: organization admins only, even for status and labels. The API reads them as the caller.
create policy provider_connections_select on provider_connections for select using (can_admin_org(org_id));
create policy provider_connections_write on provider_connections for all
  using (can_admin_org(org_id)) with check (can_admin_org(org_id));
