-- Alerts on a phone or desktop (Web Push). One row per browser or installed app a person turned alerts on for.
-- Written only by the API (service role), so one device can move to whoever signs in on it last.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);
create index push_subscriptions_user_idx on push_subscriptions(user_id);
alter table push_subscriptions enable row level security;
create policy push_subscriptions_read_own on push_subscriptions for select to authenticated using (user_id = auth.uid());

-- What each person wants alerts for, shared by all their devices. No row means the defaults (everything on).
create table push_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- Alerts about your own product's events (the example worker does not send any: add yours).
  updates boolean not null default true,
  -- Alerts when sending/usage has stopped (plan used up or ended, or put on hold).
  attention boolean not null default true,
  -- Leave names and details out of the alert, so they are not readable on a lock screen.
  hide_details boolean not null default false,
  muted_project_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table push_preferences enable row level security;
create policy push_preferences_read_own on push_preferences for select to authenticated using (user_id = auth.uid());

-- Where the alert worker stopped looking, so it survives Redis being emptied. Worker-only (no policy).
create table push_state (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table push_state enable row level security;
