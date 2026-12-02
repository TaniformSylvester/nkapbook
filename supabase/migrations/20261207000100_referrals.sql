-- Refer a group: each group has an invite link (nkapbook.com/r/NKAP-XXXXXX). When a group that joined
-- through it makes its first real subscription payment, both groups get one free month, once.

alter table public.groups add column referred_by uuid references public.groups (id);
create index groups_referred_by on public.groups (referred_by);

create table public.referral_rewards (
  referred_group_id uuid primary key references public.groups (id),
  referrer_group_id uuid not null references public.groups (id),
  rewarded_at timestamptz not null default now()
);
alter table public.referral_rewards enable row level security;
revoke all on public.referral_rewards from anon, authenticated;

-- Free months are recorded in the payment history with amount 0.
alter table public.subscription_payments drop constraint if exists subscription_payments_amount_check;
alter table public.subscription_payments add constraint subscription_payments_amount_check check (amount >= 0);

drop function public.create_group(text, text, public.lang, public.meeting_frequency, smallint, bigint, date, text, text);
create or replace function public.create_group(
  p_name text, p_town text, p_language public.lang, p_frequency public.meeting_frequency,
  p_meeting_day smallint, p_contribution_per_hand bigint, p_start_date date, p_president_name text,
  p_currency text default 'XAF', p_ref text default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  gid uuid;
  ph text;
  referrer uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select phone into ph from auth.users where id = uid;
  insert into public.groups (name, town, language, frequency, meeting_day, contribution_per_hand, start_date, created_by, plan, paid_until, currency)
  values (p_name, p_town, p_language, p_frequency, p_meeting_day, p_contribution_per_hand, coalesce(p_start_date, current_date), uid,
          'trial', (now() at time zone 'Africa/Douala')::date + 60, coalesce(p_currency, 'XAF'))
  returning id into gid;
  -- invited by another njangi (code NKAP-XXXXXX)? Not counted when you invite yourself.
  if p_ref ~ '^NKAP-[0-9A-Fa-f]{6}$' then
    select g.id into referrer from public.groups g
    where upper(substr(replace(g.id::text, '-', ''), 1, 6)) = upper(substr(p_ref, 6)) and g.id <> gid
    order by g.created_at limit 1;
    if referrer is not null and not exists (
      select 1 from public.members m where m.group_id = referrer and m.user_id = uid and m.role <> 'member'
    ) then
      update public.groups set referred_by = referrer where id = gid;
    end if;
  end if;
  insert into public.members (group_id, name, phone, role, user_id)
  values (gid, p_president_name,
          case when ph ~ '^[1-9][0-9]{7,14}$' and (ph !~ '^237' or ph ~ '^237[26][0-9]{8}$') then ph end,
          'president', uid);
  return gid;
end;
$$;
revoke all on function public.create_group(text, text, public.lang, public.meeting_frequency, smallint, bigint, date, text, text, text) from public, anon;
grant execute on function public.create_group(text, text, public.lang, public.meeting_frequency, smallint, bigint, date, text, text, text) to authenticated;

create or replace function private.groups_guard()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then return new; end if;
  if new.plan <> old.plan and not private.is_platform_admin() then
    raise exception 'only the platform admin can change the plan';
  end if;
  if new.paid_until is distinct from old.paid_until and not private.is_platform_admin() then
    raise exception 'only the platform admin can change the subscription';
  end if;
  if new.created_by is distinct from old.created_by then raise exception 'created_by is fixed'; end if;
  if new.currency <> old.currency and exists (select 1 from public.ledger_entries e where e.group_id = old.id) then
    raise exception 'currency_locked: the currency can''t change once money has been recorded';
  end if;
  if new.referred_by is distinct from old.referred_by then
    raise exception 'who invited a group can''t be changed';
  end if;
  if new.opening_at is distinct from old.opening_at then
    raise exception 'opening balances are set only by record_opening_balances';
  end if;
  return new;
end;
$$;

create or replace function public.admin_record_subscription(
  p_group uuid, p_months int, p_amount bigint, p_method public.pay_method, p_reference text default null, p_note text default null
) returns date language plpgsql security definer set search_path = ''
as $$
declare
  g public.groups;
  today date := (now() at time zone 'Africa/Douala')::date;
  new_end date;
  r public.groups;
  r_end date;
begin
  if not private.is_platform_admin() then raise exception 'not allowed'; end if;
  select * into g from public.groups where id = p_group for update;
  if g.id is null then raise exception 'group not found'; end if;
  new_end := (greatest(coalesce(g.paid_until, today), today) + make_interval(months => p_months))::date;
  insert into public.subscription_payments (group_id, months, amount, method, reference, note, paid_until_before, paid_until_after, recorded_by)
  values (p_group, p_months, p_amount, p_method, nullif(trim(p_reference), ''), nullif(trim(p_note), ''), g.paid_until, new_end, auth.uid());
  update public.groups set paid_until = new_end, plan = 'paid' where id = p_group;

  -- Invited group's first real payment: one free month for it and for the group that invited it, once.
  if g.referred_by is not null and p_amount > 0
     and not exists (select 1 from public.referral_rewards where referred_group_id = p_group) then
    insert into public.referral_rewards (referred_group_id, referrer_group_id) values (p_group, g.referred_by);
    insert into public.subscription_payments (group_id, months, amount, method, note, paid_until_before, paid_until_after, recorded_by)
    values (p_group, 1, 0, 'other', 'Free month: joined through an invitation', new_end, (new_end + interval '1 month')::date, auth.uid());
    new_end := (new_end + interval '1 month')::date;
    update public.groups set paid_until = new_end where id = p_group;
    select * into r from public.groups where id = g.referred_by for update;
    if r.plan in ('trial', 'paid') then
      r_end := (greatest(coalesce(r.paid_until, today), today) + interval '1 month')::date;
      insert into public.subscription_payments (group_id, months, amount, method, note, paid_until_before, paid_until_after, recorded_by)
      values (r.id, 1, 0, 'other', 'Free month: a group you invited subscribed', r.paid_until, r_end, auth.uid());
      update public.groups set paid_until = r_end where id = r.id;
    end if;
  end if;
  return new_end;
end;
$$;

-- For the group's officials: how many groups joined through their link, and how many free months it earned.
create or replace function public.referral_stats(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_group_official(p_group) then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'joined', (select count(*) from public.groups where referred_by = p_group),
    'rewarded', (select count(*) from public.referral_rewards where referrer_group_id = p_group));
end;
$$;
revoke all on function public.referral_stats(uuid) from public, anon;
grant execute on function public.referral_stats(uuid) to authenticated;
