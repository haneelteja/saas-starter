-- Password history, the one-time welcome email marker, and connection alerts.
create table password_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  hash text not null,
  created_at timestamptz not null default now()
);
create index password_history_user_idx on password_history (user_id, created_at desc);
alter table password_history enable row level security;

create or replace function current_password_matches(p_user uuid, p_password text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions, auth as $$
  select coalesce(
    (select u.encrypted_password is not null
        and u.encrypted_password <> ''
        and u.encrypted_password = crypt(p_password, u.encrypted_password)
       from auth.users u where u.id = p_user),
    false);
$$;
revoke execute on function current_password_matches(uuid, text) from public, anon, authenticated;
grant execute on function current_password_matches(uuid, text) to service_role;

create table if not exists welcome_emails (
  user_id uuid primary key references auth.users(id) on delete cascade,
  sent_at timestamptz not null default now()
);

alter table welcome_emails enable row level security;
revoke all on welcome_emails from anon, authenticated;

-- A connection that stops working is recorded here; the worker emails the organization's owners once per problem.
create table connection_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  connection_id uuid not null references provider_connections(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  skipped_reason text
);
create index connection_alerts_pending_idx on connection_alerts (created_at) where notified_at is null;
create index connection_alerts_connection_idx on connection_alerts (connection_id, created_at desc);
alter table connection_alerts enable row level security;

-- Only an alert still waiting to go out, or one that was sent, suppresses a new one for six hours. Recording the alert
-- never blocks the status change itself.
create or replace function record_connection_alert()
returns trigger
language plpgsql
security definer
set search_path = public as $$
begin
  begin
    if not exists (
      select 1 from connection_alerts a
      where a.connection_id = new.id
        and a.created_at > now() - interval '6 hours'
        and (a.notified_at is null or a.skipped_reason is null)
    ) then
      insert into connection_alerts (org_id, connection_id, reason) values (new.org_id, new.id, new.needs_reconnect_reason);
    end if;
  exception when others then
    raise warning 'record_connection_alert failed: %', sqlerrm;
  end;
  return new;
end;
$$;

create trigger provider_connections_broke
  after update of status on provider_connections
  for each row
  when (new.status = 'needs_reconnect' and old.status is distinct from new.status)
  execute function record_connection_alert();
