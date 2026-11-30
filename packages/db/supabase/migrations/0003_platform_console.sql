-- Platform console: settings, the platform's own encrypted keys, email wording, and per-customer AI use.
create table platform_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table platform_settings enable row level security;

create table platform_credentials (
  key text primary key,
  provider text not null,
  encrypted_credentials bytea,
  encryption_iv bytea,
  encryption_tag bytea,
  encrypted_dek bytea,
  dek_iv bytea,
  dek_tag bytea,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table platform_credentials enable row level security;

create table platform_email_templates (
  key text primary key check (key in ('invite', 'welcome', 'connection_alert')),
  subject text not null,
  body text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table platform_email_templates enable row level security;

create table platform_ai_usage (
  org_id uuid not null references organizations(id) on delete cascade,
  period text not null,
  calls integer not null default 0,
  primary key (org_id, period)
);
alter table platform_ai_usage enable row level security;

create table platform_org_limits (
  org_id uuid primary key references organizations(id) on delete cascade,
  ai_monthly_calls integer check (ai_monthly_calls is null or ai_monthly_calls >= 0),
  updated_at timestamptz not null default now()
);
alter table platform_org_limits enable row level security;

create or replace function bump_platform_ai_usage(p_org_id uuid, p_period text)
returns integer
language sql
security definer
set search_path = public as $$
  insert into platform_ai_usage (org_id, period, calls) values (p_org_id, p_period, 1)
  on conflict (org_id, period) do update set calls = platform_ai_usage.calls + 1
  returning calls;
$$;
revoke execute on function bump_platform_ai_usage(uuid, text) from public, anon, authenticated;
grant execute on function bump_platform_ai_usage(uuid, text) to service_role;


-- Per-organization usage counters (for example AI calls this month). Read by organization admins; written by the
-- API and worker through increment_usage_counter.
create table usage_counters (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  period text not null,
  metric text not null,
  count bigint not null default 0,
  unique (org_id, project_id, period, metric)
);
alter table usage_counters enable row level security;
create policy usage_counters_select on usage_counters for select using (can_admin_org(org_id));

-- project_id is always given (never null), so this matches the unique constraint above exactly: Postgres does not
-- treat two NULLs as equal, so an organization-level row would let concurrent requests create duplicates.
create or replace function increment_usage_counter(p_org_id uuid, p_project_id uuid, p_period text, p_metric text)
returns bigint as $$
  insert into usage_counters (org_id, project_id, period, metric, count)
  values (p_org_id, p_project_id, p_period, p_metric, 1)
  on conflict (org_id, project_id, period, metric)
  do update set count = usage_counters.count + 1
  returning count;
$$ language sql;

revoke execute on function increment_usage_counter(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function increment_usage_counter(uuid, uuid, text, text) to service_role;
