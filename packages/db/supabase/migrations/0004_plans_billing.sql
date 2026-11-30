-- Plans, each organization's allowance, payments and the quota functions. A plan sells "units" (the source app
-- called them messages): rename them to what you sell, or keep them as generic usage credits.
-- Plans and message allowances.
--
-- Every organization has one billing row holding a BALANCE of messages (email
-- and WhatsApp share it). Each send takes one off the balance, atomically and
-- exactly once per message (message_quota_charges); a paid plan ADDS its
-- messages to whatever is left. When the balance or the period runs out,
-- sending is put on hold (org_billing.held) and stays on hold until someone in
-- the organization resumes it, so nothing already queued is lost or sent
-- unexpectedly after paying.
--
-- All of these tables are written only by the service role (the API and
-- worker). Members may read their own organization's billing.

create table billing_plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  is_trial boolean not null default false,
  price_inr integer not null default 0 check (price_inr >= 0),
  message_limit integer not null check (message_limit >= 0),
  duration_days integer not null check (duration_days between 1 and 3660),
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table billing_plans enable row level security;
create policy billing_plans_read on billing_plans for select to authenticated using (active);

insert into billing_plans (key, name, is_trial, price_inr, message_limit, duration_days, sort) values
  ('trial', 'Trial', true, 0, 30, 7, 0),
  ('basic', 'Basic', false, 2500, 1000, 30, 1),
  ('pro', 'Pro', false, 5000, 10000, 30, 2);

create table org_billing (
  org_id uuid primary key references organizations(id) on delete cascade,
  plan_id uuid references billing_plans(id) on delete set null,
  balance integer not null default 0,
  sent_in_period integer not null default 0,
  period_start timestamptz not null default now(),
  period_end timestamptz not null,
  -- Platform-granted: sends are still counted but never run out.
  unlimited boolean not null default false,
  -- Sending paused for plan reasons until the organization resumes it.
  held boolean not null default false,
  held_reason text,
  held_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table org_billing enable row level security;
create policy org_billing_read on org_billing for select to authenticated using (exists (select 1 from memberships m where m.org_id = org_billing.org_id and m.user_id = auth.uid()));

-- One row per message that has been counted. Deliberately not a foreign key to
-- messages: the count must outlive a message row that is later cleaned up.
create table message_quota_charges (
  message_id uuid primary key,
  org_id uuid not null references organizations(id) on delete cascade,
  from_balance boolean not null default true,
  created_at timestamptz not null default now()
);
create index message_quota_charges_org_idx on message_quota_charges (org_id, created_at);
alter table message_quota_charges enable row level security;

create table payment_orders (
  id uuid primary key default gen_random_uuid(),
  txnid text not null unique,
  org_id uuid not null references organizations(id) on delete cascade,
  plan_id uuid not null references billing_plans(id),
  amount_inr numeric(12, 2) not null check (amount_inr >= 1),
  status text not null default 'created' check (status in ('created', 'paid', 'failed', 'mismatch')),
  gateway text not null default 'easebuzz',
  gateway_ref text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index payment_orders_org_idx on payment_orders (org_id, created_at desc);
alter table payment_orders enable row level security;
create policy payment_orders_read on payment_orders for select to authenticated using (can_admin_org(org_id));

-- ---------------------------------------------------------------------------
-- Counting a send. 'ok' also when the message was already counted (a retry).
-- ---------------------------------------------------------------------------
create or replace function reserve_message_quota(p_org uuid, p_message uuid)
returns text
language plpgsql
security definer
set search_path = public as $$
declare b org_billing%rowtype;
begin
  select * into b from org_billing where org_id = p_org for update;
  -- No billing row should never happen (a trigger makes one); don't stop a customer's sending if it does.
  if not found then return 'ok'; end if;
  if exists (select 1 from message_quota_charges where message_id = p_message) then return 'ok'; end if;
  if b.period_end <= now() and not b.unlimited then return 'expired'; end if;
  if b.unlimited then
    insert into message_quota_charges (message_id, org_id, from_balance) values (p_message, p_org, false);
    update org_billing set sent_in_period = sent_in_period + 1, updated_at = now() where org_id = p_org;
    return 'ok';
  end if;
  if b.balance <= 0 then return 'exhausted'; end if;
  insert into message_quota_charges (message_id, org_id, from_balance) values (p_message, p_org, true);
  update org_billing set balance = balance - 1, sent_in_period = sent_in_period + 1, updated_at = now() where org_id = p_org;
  return 'ok';
end;
$$;

-- Giving a message back when it was never actually sent.
create or replace function refund_message_quota(p_message uuid)
returns void
language plpgsql
security definer
set search_path = public as $$
declare c message_quota_charges%rowtype;
begin
  delete from message_quota_charges where message_id = p_message returning * into c;
  if not found then return; end if;
  update org_billing
    set balance = balance + case when c.from_balance then 1 else 0 end,
        sent_in_period = greatest(sent_in_period - 1, 0),
        updated_at = now()
    where org_id = c.org_id;
end;
$$;

create or replace function hold_org_sends(p_org uuid, p_reason text)
returns void
language sql
security definer
set search_path = public as $$
  update org_billing
    set held = true, held_reason = p_reason, held_at = case when held then held_at else now() end, updated_at = now()
    where org_id = p_org;
$$;

-- Resuming is allowed only when there is something to send with.
create or replace function resume_org_sends(p_org uuid)
returns text
language plpgsql
security definer
set search_path = public as $$
declare b org_billing%rowtype;
begin
  select * into b from org_billing where org_id = p_org for update;
  if not found then return 'ok'; end if;
  if not b.unlimited then
    if b.period_end <= now() then return 'expired'; end if;
    if b.balance <= 0 then return 'exhausted'; end if;
  end if;
  update org_billing set held = false, held_reason = null, held_at = null, updated_at = now() where org_id = p_org;
  return 'ok';
end;
$$;

-- A paid plan: its messages are ADDED to what's left, and a fresh period starts.
create or replace function grant_plan(p_org uuid, p_plan uuid)
returns void
language plpgsql
security definer
set search_path = public as $$
declare pl billing_plans%rowtype;
begin
  select * into pl from billing_plans where id = p_plan;
  if not found then raise exception 'unknown plan'; end if;
  insert into org_billing (org_id, plan_id, balance, period_start, period_end)
    values (p_org, p_plan, pl.message_limit, now(), now() + make_interval(days => pl.duration_days))
  on conflict (org_id) do update set
    plan_id = p_plan,
    balance = org_billing.balance + pl.message_limit,
    sent_in_period = 0,
    period_start = now(),
    period_end = now() + make_interval(days => pl.duration_days),
    updated_at = now();
end;
$$;

-- Platform admin adjustments on one organization (add messages, extend, unlimited).
create or replace function adjust_org_billing(p_org uuid, p_add_messages integer, p_extend_days integer, p_unlimited boolean)
returns void
language plpgsql
security definer
set search_path = public as $$
begin
  update org_billing set
    balance = greatest(balance + coalesce(p_add_messages, 0), 0),
    period_end = case when coalesce(p_extend_days, 0) <> 0 then greatest(period_end, now()) + make_interval(days => p_extend_days) else period_end end,
    unlimited = coalesce(p_unlimited, unlimited),
    updated_at = now()
  where org_id = p_org;
end;
$$;

-- The payment came back: once only, and only for the amount that was asked for.
-- Returns 'paid', 'already' (seen before), 'mismatch' or 'unknown'.
create or replace function complete_payment_order(p_txnid text, p_amount numeric, p_gateway_ref text)
returns text
language plpgsql
security definer
set search_path = public as $$
declare o payment_orders%rowtype;
begin
  select * into o from payment_orders where txnid = p_txnid for update;
  if not found then return 'unknown'; end if;
  if o.status = 'paid' then return 'already'; end if;
  if o.amount_inr <> p_amount then
    update payment_orders set status = 'mismatch', gateway_ref = p_gateway_ref where id = o.id;
    return 'mismatch';
  end if;
  update payment_orders set status = 'paid', gateway_ref = p_gateway_ref, paid_at = now() where id = o.id;
  perform grant_plan(o.org_id, o.plan_id);
  return 'paid';
end;
$$;

revoke execute on function reserve_message_quota(uuid, uuid) from public, anon, authenticated;
revoke execute on function refund_message_quota(uuid) from public, anon, authenticated;
revoke execute on function hold_org_sends(uuid, text) from public, anon, authenticated;
revoke execute on function resume_org_sends(uuid) from public, anon, authenticated;
revoke execute on function grant_plan(uuid, uuid) from public, anon, authenticated;
revoke execute on function adjust_org_billing(uuid, integer, integer, boolean) from public, anon, authenticated;
revoke execute on function complete_payment_order(text, numeric, text) from public, anon, authenticated;
grant execute on function reserve_message_quota(uuid, uuid) to service_role;
grant execute on function refund_message_quota(uuid) to service_role;
grant execute on function hold_org_sends(uuid, text) to service_role;
grant execute on function resume_org_sends(uuid) to service_role;
grant execute on function grant_plan(uuid, uuid) to service_role;
grant execute on function adjust_org_billing(uuid, integer, integer, boolean) to service_role;
grant execute on function complete_payment_order(text, numeric, text) to service_role;

-- Every new organization starts on the Trial plan.
create or replace function start_org_trial()
returns trigger
language plpgsql
security definer
set search_path = public as $$
declare pl billing_plans%rowtype;
begin
  select * into pl from billing_plans where key = 'trial';
  if found then
    insert into org_billing (org_id, plan_id, balance, period_start, period_end)
      values (new.id, pl.id, pl.message_limit, now(), now() + make_interval(days => pl.duration_days))
    on conflict (org_id) do nothing;
  end if;
  return new;
end;
$$;
create trigger organizations_start_trial after insert on organizations
  for each row execute function start_org_trial();

-- Organizations that already exist: a 30-day Trial from today.

alter table payment_orders add column message_limit integer;
alter table payment_orders add column duration_days integer;

create or replace function reserve_message_quota(p_org uuid, p_message uuid)
returns text
language plpgsql
security definer
set search_path = public as $$
declare b org_billing%rowtype;
begin
  select * into b from org_billing where org_id = p_org for update;
  -- No billing row should never happen (a trigger makes one); don't stop a customer's sending if it does.
  if not found then return 'ok'; end if;
  if exists (select 1 from message_quota_charges where message_id = p_message) then return 'ok'; end if;
  if b.held then return 'held'; end if;
  if b.period_end <= now() and not b.unlimited then return 'expired'; end if;
  if b.unlimited then
    insert into message_quota_charges (message_id, org_id, from_balance) values (p_message, p_org, false);
    update org_billing set sent_in_period = sent_in_period + 1, updated_at = now() where org_id = p_org;
    return 'ok';
  end if;
  if b.balance <= 0 then return 'exhausted'; end if;
  insert into message_quota_charges (message_id, org_id, from_balance) values (p_message, p_org, true);
  update org_billing set balance = balance - 1, sent_in_period = sent_in_period + 1, updated_at = now() where org_id = p_org;
  return 'ok';
end;
$$;

create or replace function grant_plan_exact(p_org uuid, p_plan uuid, p_messages integer, p_days integer)
returns void
language plpgsql
security definer
set search_path = public as $$
begin
  insert into org_billing (org_id, plan_id, balance, period_start, period_end)
    values (p_org, p_plan, p_messages, now(), now() + make_interval(days => p_days))
  on conflict (org_id) do update set
    plan_id = p_plan,
    balance = org_billing.balance + p_messages,
    sent_in_period = 0,
    period_start = now(),
    period_end = now() + make_interval(days => p_days),
    updated_at = now();
end;
$$;

create or replace function grant_plan(p_org uuid, p_plan uuid)
returns void
language plpgsql
security definer
set search_path = public as $$
declare pl billing_plans%rowtype;
begin
  select * into pl from billing_plans where id = p_plan;
  if not found then raise exception 'unknown plan'; end if;
  perform grant_plan_exact(p_org, p_plan, pl.message_limit, pl.duration_days);
end;
$$;

create or replace function complete_payment_order(p_txnid text, p_amount numeric, p_gateway_ref text)
returns text
language plpgsql
security definer
set search_path = public as $$
declare o payment_orders%rowtype; pl billing_plans%rowtype;
begin
  select * into o from payment_orders where txnid = p_txnid for update;
  if not found then return 'unknown'; end if;
  if o.status = 'paid' then return 'already'; end if;
  if o.amount_inr <> p_amount then
    update payment_orders set status = 'mismatch', gateway_ref = p_gateway_ref where id = o.id;
    return 'mismatch';
  end if;
  select * into pl from billing_plans where id = o.plan_id;
  update payment_orders set status = 'paid', gateway_ref = p_gateway_ref, paid_at = now() where id = o.id;
  perform grant_plan_exact(o.org_id, o.plan_id, coalesce(o.message_limit, pl.message_limit), coalesce(o.duration_days, pl.duration_days));
  return 'paid';
end;
$$;

revoke execute on function grant_plan_exact(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function grant_plan_exact(uuid, uuid, integer, integer) to service_role;
