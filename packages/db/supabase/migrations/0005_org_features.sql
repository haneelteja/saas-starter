-- Optional features the platform administrator switches on per customer (see ORG_FEATURES in packages/core).
-- One row per organization; `flags` holds { "featureKey": true }. Anything not stored is off.
create table org_features (
  org_id uuid primary key references organizations(id) on delete cascade,
  flags jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table org_features enable row level security;
create policy org_features_read on org_features for select to authenticated
  using (exists (select 1 from memberships m where m.org_id = org_features.org_id and m.user_id = auth.uid()));
