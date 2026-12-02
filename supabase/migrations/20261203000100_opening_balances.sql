-- Opening balances: a group that was already running in a notebook brings its position into NkapBook
-- once, before its first meeting. Turns already collected are marked so the next collector is right.

-- 1. Turns collected before NkapBook ------------------------------------------------------------
alter table public.cycle_slots add column collected_before boolean not null default false;

create or replace function public.open_meeting(p_group uuid, p_date date, p_id uuid default null)
returns uuid language plpgsql set search_path = ''
as $$
declare
  g public.groups;
  cyc uuid;
  mid uuid := coalesce(p_id, gen_random_uuid());
  existing uuid;
begin
  if not private.is_group_official(p_group) then raise exception 'not allowed'; end if;
  -- an existing meeting can always be reopened and finished
  select id into existing from public.meetings where id = mid or (group_id = p_group and date = p_date) limit 1;
  if existing is not null then return existing; end if;
  if not private.can_open_meetings(p_group) then
    raise exception 'subscription_ended: renew the NkapBook subscription to open new meetings';
  end if;

  select * into g from public.groups where id = p_group;
  select id into cyc from public.cycles where group_id = p_group and status = 'active';

  insert into public.meetings (id, group_id, cycle_id, date, status, opened_at, created_by)
  values (mid, p_group, cyc, p_date, 'open', now(), auth.uid());

  if cyc is not null then
    update public.cycle_slots set meeting_id = mid
    where id in (
      select id from public.cycle_slots
      where cycle_id = cyc and meeting_id is null and not collected_before
      order by position limit g.collectors_per_meeting
    );
  end if;

  insert into public.ledger_entries (id, group_id, member_id, meeting_id, account, kind, amount, recorded_by)
  select gen_random_uuid(), p_group, m.id, mid, 'njangi', 'contribution_due',
         m.hands * g.contribution_per_hand, auth.uid()
  from public.members m
  where m.group_id = p_group and m.status = 'active';

  return mid;
end;
$$;

create or replace function public.complete_cycle(p_cycle uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare gid uuid;
begin
  select group_id into gid from public.cycles where id = p_cycle and status = 'active';
  if gid is null or not private.is_group_official(gid) then raise exception 'not allowed'; end if;
  if exists (select 1 from public.cycle_slots where cycle_id = p_cycle and meeting_id is null and not collected_before) then
    raise exception 'some hands have not collected yet';
  end if;
  update public.cycles set status = 'completed' where id = p_cycle;
end;
$$;

-- The member's link skips turns collected before NkapBook when it says who collects next.
create or replace function public.member_view(p_token text, p_ip text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  l public.member_links;
  mem public.members;
  g public.groups;
  cyc uuid;
  res jsonb;
begin
  if not private.hit_rate_limit('link_ip', coalesce(p_ip, '?'), 120, 600) then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,64}$' then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not private.hit_rate_limit('link_token', p_token, 300, 3600) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  l := private.link_member(p_token);
  if l.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if l.revoked_at is not null then return jsonb_build_object('status', 'revoked'); end if;

  update public.member_links set last_opened_at = now() where id = l.id;
  select * into mem from public.members where id = l.member_id;
  select * into g from public.groups where id = mem.group_id;
  select id into cyc from public.cycles where group_id = g.id and status in ('active', 'draft') order by status limit 1;

  with le as (
    select e.*, case when e.reverses_entry_id is null then e.amount else -e.amount end as net,
           coalesce(mt.date, (e.recorded_at at time zone 'Africa/Douala')::date) as on_date
    from public.ledger_entries e left join public.meetings mt on mt.id = e.meeting_id
    where e.member_id = mem.id
  ),
  t as (
    select
      coalesce(sum(net) filter (where kind = 'contribution_paid'), 0) as paid,
      coalesce(sum(net) filter (where kind = 'contribution_due'), 0) as due,
      coalesce(sum(net) filter (where kind = 'fine_charged'), 0) as fines_charged,
      coalesce(sum(net) filter (where kind = 'fine_paid'), 0) as fines_paid,
      coalesce(sum(net) filter (where kind in ('loan_disbursed', 'loan_interest')), 0) as loan_owed,
      coalesce(sum(net) filter (where kind = 'loan_repaid'), 0) as loan_repaid,
      coalesce(sum(net) filter (where kind = 'event_due'), 0) as events_due,
      coalesce(sum(net) filter (where kind = 'event_paid'), 0) as events_paid,
      coalesce(sum(net) filter (where kind = 'payout'), 0) as received
    from le
  ),
  next_slot as (
    select s.planned_date, m.name
    from public.cycle_slots s join public.cycles c on c.id = s.cycle_id join public.members m on m.id = s.member_id
    where c.group_id = g.id and c.status = 'active' and s.meeting_id is null and not s.collected_before
    order by s.position limit 1
  )
  select jsonb_build_object(
    'status', 'ok',
    'member', jsonb_build_object('name', mem.name, 'hands', mem.hands, 'status', mem.status),
    'group', jsonb_build_object('name', g.name, 'town', g.town, 'language', g.language, 'currency', g.currency,
                                'contribution_per_hand', g.contribution_per_hand,
                                'frequency', g.frequency, 'meeting_day', g.meeting_day),
    'totals', (select jsonb_build_object(
        'paid', paid,
        'contribution_owing', greatest(due - paid, 0),
        'credit', greatest(paid - due, 0),
        'fines_owing', greatest(fines_charged - fines_paid, 0),
        'loans_owing', greatest(loan_owed - loan_repaid, 0),
        'events_owing', greatest(events_due - events_paid, 0),
        'received', received) from t),
    'next', (select jsonb_build_object('date', planned_date, 'collector', split_part(name, ' ', 1)) from next_slot),
    'turns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', s.position, 'hand_no', s.hand_no, 'planned_date', s.planned_date,
        'meeting_date', mt.date, 'collected_before', s.collected_before, 'cycle_status', c.status) order by s.position)
      from public.cycle_slots s join public.cycles c on c.id = s.cycle_id
      left join public.meetings mt on mt.id = s.meeting_id
      where s.member_id = mem.id and c.id = cyc), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amount', p.amount, 'method', p.method, 'date', p.on_date,
        'confirmed_at', pc.confirmed_at) order by p.on_date desc)
      from le p left join public.payout_confirmations pc on pc.payout_entry_id = p.id
      where p.kind = 'payout' and p.reverses_entry_id is null
        and not exists (select 1 from public.ledger_entries r where r.reverses_entry_id = p.id)), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(h order by h->>'at' desc) from (
        select jsonb_build_object(
          'id', e.id, 'kind', e.kind, 'amount', e.amount, 'method', e.method, 'date', e.on_date,
          'at', e.recorded_at, 'correction', e.reverses_entry_id is not null, 'reason', e.reason,
          'corrected', exists (select 1 from public.ledger_entries r where r.reverses_entry_id = e.id)) as h
        from le e order by e.recorded_at desc limit 60) x), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;

-- Mark the first p_count turns of a cycle as collected before NkapBook (0 clears it).
-- Only while none of the cycle's turns has been paid out at a meeting in NkapBook.
create or replace function public.set_collected_before(p_cycle uuid, p_count int)
returns void language plpgsql security definer set search_path = ''
as $$
declare c public.cycles;
begin
  select * into c from public.cycles where id = p_cycle;
  if c.id is null or not private.is_group_official(c.group_id) then raise exception 'not allowed'; end if;
  if c.status = 'completed' then raise exception 'this cycle is finished'; end if;
  if exists (select 1 from public.cycle_slots where cycle_id = p_cycle and meeting_id is not null) then
    raise exception 'turns already collected at a meeting in NkapBook: the turns before it can no longer be changed';
  end if;
  if p_count < 0 or p_count > (select count(*) from public.cycle_slots where cycle_id = p_cycle) then
    raise exception 'invalid number of turns';
  end if;
  update public.cycle_slots set collected_before = (position <= p_count) where cycle_id = p_cycle;
end;
$$;
revoke all on function public.set_collected_before(uuid, int) from public, anon;
grant execute on function public.set_collected_before(uuid, int) to authenticated;

-- 2. Money brought in from the notebook ------------------------------------------------------------
alter table public.groups add column opening_at timestamptz;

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
  if new.opening_at is distinct from old.opening_at then
    raise exception 'opening balances are set only by record_opening_balances';
  end if;
  return new;
end;
$$;

-- p_data = { "members": [{ "member_id", "owing", "fines", "savings", "loan", "loan_due" }], "fund_cash": number|null }
-- Every amount is recorded as an ordinary entry with the note "Opening balance", so balances, member
-- links, loans and the share-out all include it. All of it, or nothing; only once; only before the
-- group's first meeting.
create or replace function public.record_opening_balances(p_group uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  g public.groups;
  uid uuid := auth.uid();
  m jsonb;
  mid uuid;
  amt bigint;
  fid uuid;
  lid uuid;
  due date;
  today date := (now() at time zone 'Africa/Douala')::date;
  cash bigint;
  diff bigint;
  note text := 'Opening balance';
  n int := 0;
begin
  select * into g from public.groups where id = p_group;
  if g.id is null or not private.is_group_official(p_group) then raise exception 'not allowed'; end if;
  if g.opening_at is not null then raise exception 'opening_done: opening balances were already recorded'; end if;
  if exists (select 1 from public.meetings where group_id = p_group) then
    raise exception 'opening_after_meetings: opening balances can only be entered before the first meeting';
  end if;

  for m in select * from jsonb_array_elements(coalesce(p_data -> 'members', '[]'::jsonb)) loop
    mid := (m ->> 'member_id')::uuid;
    if not exists (select 1 from public.members where id = mid and group_id = p_group) then
      raise exception 'member not in this group';
    end if;

    amt := coalesce((m ->> 'owing')::bigint, 0);
    if amt < 0 then raise exception 'amounts can''t be negative'; end if;
    if amt > 0 then
      insert into public.ledger_entries (id, group_id, member_id, account, kind, amount, note, recorded_by)
      values (gen_random_uuid(), p_group, mid, 'njangi', 'contribution_due', amt, note, uid);
      n := n + 1;
    end if;

    amt := coalesce((m ->> 'fines')::bigint, 0);
    if amt < 0 then raise exception 'amounts can''t be negative'; end if;
    if amt > 0 then
      fid := gen_random_uuid();
      insert into public.fines (id, group_id, member_id, type, note, created_by)
      values (fid, p_group, mid, 'custom', note, uid);
      insert into public.ledger_entries (id, group_id, member_id, fine_id, account, kind, amount, note, recorded_by)
      values (gen_random_uuid(), p_group, mid, fid, case when g.fines_go_to_fund then 'fund' else 'njangi' end::public.ledger_account,
              'fine_charged', amt, note, uid);
      n := n + 1;
    end if;

    amt := coalesce((m ->> 'savings')::bigint, 0);
    if amt < 0 then raise exception 'amounts can''t be negative'; end if;
    if amt > 0 then
      insert into public.ledger_entries (id, group_id, member_id, account, kind, amount, method, note, recorded_by)
      values (gen_random_uuid(), p_group, mid, 'fund', 'fund_deposit', amt, 'other', note, uid);
      n := n + 1;
    end if;

    -- a loan still running: what is left to repay (interest already included), and when it's due
    amt := coalesce((m ->> 'loan')::bigint, 0);
    if amt < 0 then raise exception 'amounts can''t be negative'; end if;
    if amt > 0 then
      due := coalesce((m ->> 'loan_due')::date, today + 90);
      if due < today then due := today; end if;
      lid := gen_random_uuid();
      insert into public.loans (id, group_id, member_id, principal, interest_rate_pct, interest_basis,
                                start_date, due_date, term_months, method, note, created_by)
      values (lid, p_group, mid, amt, 0, 'flat', today, due, public.loan_term_months(today, due), 'other', note, uid);
      insert into public.ledger_entries (id, group_id, member_id, loan_id, account, kind, amount, method, note, recorded_by)
      values (gen_random_uuid(), p_group, mid, lid, 'fund', 'loan_disbursed', amt, 'other', note, uid);
      n := n + 1;
    end if;
  end loop;

  -- The cash really in the savings box: the difference is profit (or a shortfall) already in the fund.
  if p_data ? 'fund_cash' and jsonb_typeof(p_data -> 'fund_cash') = 'number' then
    cash := (p_data ->> 'fund_cash')::bigint;
    if cash < 0 then raise exception 'amounts can''t be negative'; end if;
    select fund_balance into diff from public.group_accounts where group_id = p_group;
    diff := cash - coalesce(diff, 0);
    if diff <> 0 then
      insert into public.ledger_entries (id, group_id, account, kind, amount, method, note, recorded_by)
      values (gen_random_uuid(), p_group, 'fund', case when diff > 0 then 'fund_deposit' else 'fund_withdrawal' end::public.ledger_kind,
              abs(diff), 'other', 'Opening balance: difference with the cash in the savings box', uid);
      n := n + 1;
    end if;
  end if;

  update public.groups set opening_at = now() where id = p_group;
  return jsonb_build_object('status', 'ok', 'entries', n);
end;
$$;
revoke all on function public.record_opening_balances(uuid, jsonb) from public, anon;
grant execute on function public.record_opening_balances(uuid, jsonb) to authenticated;
