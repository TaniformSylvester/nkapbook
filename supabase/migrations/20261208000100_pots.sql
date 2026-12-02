-- Several pots in one group: e.g. a small and a big njangi with the same members.
-- The group's own settings stay "the main pot". Extra pots have their own amount per hand, their own
-- members and hands, and their own turn order. At each meeting every pot's dues are added up for each
-- member; each pot's collectors get that pot's money. A member pays their total as before.

create table public.pots (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id),
  name text not null check (char_length(trim(name)) between 1 and 40),
  contribution_per_hand bigint not null check (contribution_per_hand > 0),
  collectors_per_meeting smallint not null default 1 check (collectors_per_meeting between 1 and 10),
  status text not null default 'active' check (status in ('active', 'closed')),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (group_id, id)
);
create table public.pot_members (
  pot_id uuid not null,
  group_id uuid not null,
  member_id uuid not null,
  hands smallint not null default 1 check (hands between 1 and 10),
  primary key (pot_id, member_id),
  foreign key (group_id, pot_id) references public.pots (group_id, id) on delete cascade,
  foreign key (group_id, member_id) references public.members (group_id, id)
);
alter table public.pots enable row level security;
alter table public.pot_members enable row level security;
revoke all on public.pots, public.pot_members from anon, authenticated;
grant select, insert, update on public.pots to authenticated;
grant select, insert, update, delete on public.pot_members to authenticated;
create policy pots_read on public.pots for select to authenticated using (private.can_read_group(group_id));
create policy pots_insert on public.pots for insert to authenticated
  with check (private.is_group_official(group_id) and created_by = (select auth.uid()));
create policy pots_update on public.pots for update to authenticated
  using (private.is_group_official(group_id)) with check (private.is_group_official(group_id));
create policy pot_members_read on public.pot_members for select to authenticated using (private.can_read_group(group_id));
create policy pot_members_write on public.pot_members for all to authenticated
  using (private.is_group_official(group_id)) with check (private.is_group_official(group_id));
create trigger audit_pots after insert or update or delete on public.pots for each row execute function private.audit_row();
create trigger audit_pot_members after insert or update or delete on public.pot_members for each row execute function private.audit_row();

-- A turn order belongs to the main pot (pot_id null) or to one extra pot; one open per pot.
alter table public.cycles add column pot_id uuid;
alter table public.cycles add constraint cycles_pot_fk foreign key (group_id, pot_id) references public.pots (group_id, id);
drop index public.cycles_one_open;
create unique index cycles_one_open on public.cycles (group_id, coalesce(pot_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('draft', 'active');

-- What a member owes at a meeting, per pot (null = main pot).
alter table public.ledger_entries add column pot_id uuid;
alter table public.ledger_entries add constraint ledger_pot_fk foreign key (group_id, pot_id) references public.pots (group_id, id);

create or replace function private.fill_slots(p_cycle uuid, p_method public.order_method, p_order jsonb, p_witness text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  c public.cycles;
  g public.groups;
  per_meeting smallint;
  v_seed text;
  n_hands int;
  n_given int;
begin
  select * into c from public.cycles where id = p_cycle;
  select * into g from public.groups where id = c.group_id;
  per_meeting := coalesce((select collectors_per_meeting from public.pots where id = c.pot_id), g.collectors_per_meeting);
  if c.status <> 'draft' then raise exception 'the order is locked once the cycle has started'; end if;

  delete from public.cycle_slots where cycle_id = p_cycle;

  create temp table _hands on commit drop as
    select m.id as member_id, m.name, h.n::smallint as hand_no
    from public.members m
    left join public.pot_members pm on pm.pot_id = c.pot_id and pm.member_id = m.id,
    generate_series(1, case when c.pot_id is null then m.hands else pm.hands end) h(n)
    where m.group_id = c.group_id and m.status = 'active' and (c.pot_id is null or pm.member_id is not null);
  select count(*) into n_hands from _hands;
  if n_hands = 0 then raise exception 'add members before setting the order'; end if;

  if p_method = 'manual' then
    create temp table _order on commit drop as
      select (e ->> 'member_id')::uuid as member_id, (e ->> 'hand_no')::smallint as hand_no, i::int as pos
      from jsonb_array_elements(coalesce(p_order, '[]'::jsonb)) with ordinality t(e, i);
    select count(*) into n_given from _order;
    if n_given <> n_hands
       or (select count(*) from (select distinct member_id, hand_no from _order) d) <> n_hands
       or exists (select 1 from _order o where not exists (
            select 1 from _hands h where h.member_id = o.member_id and h.hand_no = o.hand_no)) then
      raise exception 'the order must list every hand exactly once';
    end if;
    insert into public.cycle_slots (group_id, cycle_id, position, member_id, hand_no, planned_date)
    select c.group_id, p_cycle, o.pos, o.member_id, o.hand_no,
           private.nth_meeting_date(g.frequency, c.first_date, (o.pos - 1) / per_meeting)
    from _order o;
    drop table _order;
  else
    v_seed := encode(extensions.gen_random_bytes(16), 'hex');
    insert into public.cycle_slots (group_id, cycle_id, position, member_id, hand_no, planned_date)
    select c.group_id, p_cycle, r.pos, r.member_id, r.hand_no,
           private.nth_meeting_date(g.frequency, c.first_date, (r.pos - 1) / per_meeting)
    from (
      select h.*, row_number() over (
        order by encode(extensions.digest(v_seed || ':' || h.member_id || ':' || h.hand_no, 'sha256'), 'hex')
      )::int as pos
      from _hands h
    ) r;
    insert into public.cycle_draws (group_id, cycle_id, seed, result, drawn_by, witness_note)
    select c.group_id, p_cycle, v_seed,
           jsonb_agg(jsonb_build_object('position', s.position, 'member_id', s.member_id,
                     'name', m.name, 'hand_no', s.hand_no) order by s.position),
           auth.uid(), nullif(trim(p_witness), '')
    from public.cycle_slots s join public.members m on m.id = s.member_id
    where s.cycle_id = p_cycle;
  end if;

  update public.cycles set order_method = p_method where id = p_cycle;
  drop table _hands;
end;
$$;

drop function public.create_cycle(uuid, public.order_method, date, jsonb, text);
create or replace function public.create_cycle(
  p_group uuid, p_method public.order_method, p_first_date date, p_order jsonb default null, p_witness text default null,
  p_pot uuid default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare cid uuid;
begin
  if not private.is_group_official(p_group) then raise exception 'not allowed'; end if;
  if p_first_date is null then raise exception 'first date is required'; end if;
  if p_pot is not null and not exists (select 1 from public.pots where id = p_pot and group_id = p_group and status = 'active') then
    raise exception 'pot not found';
  end if;
  insert into public.cycles (group_id, number, status, order_method, first_date, created_by, pot_id)
  values (p_group, coalesce((select max(number) from public.cycles where group_id = p_group), 0) + 1,
          'draft', p_method, p_first_date, auth.uid(), p_pot)
  returning id into cid;
  perform private.fill_slots(cid, p_method, p_order, p_witness);
  return cid;
end;
$$;
revoke all on function public.create_cycle(uuid, public.order_method, date, jsonb, text, uuid) from public, anon;
grant execute on function public.create_cycle(uuid, public.order_method, date, jsonb, text, uuid) to authenticated;

create or replace function public.open_meeting(p_group uuid, p_date date, p_id uuid default null)
returns uuid language plpgsql set search_path = ''
as $$
declare
  g public.groups;
  cyc uuid;
  mid uuid := coalesce(p_id, gen_random_uuid());
  existing uuid;
  p public.pots;
  pcyc uuid;
begin
  if not private.is_group_official(p_group) then raise exception 'not allowed'; end if;
  -- an existing meeting can always be reopened and finished
  select id into existing from public.meetings where id = mid or (group_id = p_group and date = p_date) limit 1;
  if existing is not null then return existing; end if;
  if not private.can_open_meetings(p_group) then
    raise exception 'subscription_ended: renew the NkapBook subscription to open new meetings';
  end if;

  select * into g from public.groups where id = p_group;
  select id into cyc from public.cycles where group_id = p_group and status = 'active' and pot_id is null;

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

  -- extra pots: their own dues and their own collectors
  for p in select * from public.pots where group_id = p_group and status = 'active' order by created_at loop
    insert into public.ledger_entries (id, group_id, member_id, meeting_id, pot_id, account, kind, amount, recorded_by)
    select gen_random_uuid(), p_group, m.id, mid, p.id, 'njangi', 'contribution_due', pm.hands * p.contribution_per_hand, auth.uid()
    from public.pot_members pm join public.members m on m.id = pm.member_id
    where pm.pot_id = p.id and m.status = 'active';
    pcyc := null;
    select id into pcyc from public.cycles where group_id = p_group and pot_id = p.id and status = 'active';
    if pcyc is not null then
      update public.cycle_slots set meeting_id = mid
      where id in (
        select id from public.cycle_slots
        where cycle_id = pcyc and meeting_id is null and not collected_before
        order by position limit p.collectors_per_meeting
      );
    end if;
  end loop;

  return mid;
end;
$$;

create or replace function public.meeting_snapshot(p_meeting uuid)
returns jsonb language sql stable set search_path = ''
as $$
  with mt as (
    select * from public.meetings where id = p_meeting
  ),
  g as (
    select gr.* from public.groups gr join mt on mt.group_id = gr.id
  ),
  le as (
    select l.*, coalesce(lm.date, (l.recorded_at at time zone 'Africa/Douala')::date) as on_date,
           case when l.reverses_entry_id is null then l.amount else -l.amount end as net
    from public.ledger_entries l
    left join public.meetings lm on lm.id = l.meeting_id
    where l.group_id = (select group_id from mt) and l.account = 'njangi'
  ),
  today_other as (
    -- fines and loan repayments collected at this meeting (any account)
    select l.member_id,
      coalesce(sum(case when l.reverses_entry_id is null then l.amount else -l.amount end) filter (where l.kind = 'fine_paid'), 0) as fines_paid_today,
      coalesce(sum(case when l.reverses_entry_id is null then l.amount else -l.amount end) filter (where l.kind = 'loan_repaid'), 0) as loans_paid_today
    from public.ledger_entries l where l.meeting_id = p_meeting group by l.member_id
  ),
  reversed as (
    select reverses_entry_id as id from le where reverses_entry_id is not null
  ),
  per as (
    select member_id,
      coalesce(sum(net) filter (where kind = 'contribution_due' and meeting_id = p_meeting), 0) as due_today,
      coalesce(sum(net) filter (where kind = 'contribution_paid' and meeting_id = p_meeting), 0) as paid_today,
      coalesce(sum(net) filter (where kind = 'contribution_due' and meeting_id is distinct from p_meeting
                                  and on_date < (select date from mt)), 0)
      - coalesce(sum(net) filter (where kind = 'contribution_paid' and meeting_id is distinct from p_meeting
                                  and on_date <= (select date from mt)), 0) as owing_before
    from le group by member_id
  ),
  mem as (
    select m.* from public.members m
    where m.group_id = (select group_id from mt)
      and (m.status = 'active' or exists (select 1 from le where le.member_id = m.id and le.meeting_id = p_meeting))
  )
  select jsonb_build_object(
    'fetched_at', now(),
    'meeting', (select jsonb_build_object('id', id, 'group_id', group_id, 'date', date, 'status', status,
                                          'minutes', minutes, 'cycle_id', cycle_id) from mt),
    'group', (select jsonb_build_object('id', id, 'name', name, 'language', language,
                                        'contribution_per_hand', contribution_per_hand,
                                        'collectors_per_meeting', collectors_per_meeting) from g),
    -- every record already saved for this meeting, and every fine id, so the phone never counts them twice
    'entry_ids', coalesce((select jsonb_agg(l.id) from public.ledger_entries l where l.meeting_id = p_meeting), '[]'::jsonb),
    'collectors', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slot_id', s.id, 'position', s.position, 'hand_no', s.hand_no, 'member_id', s.member_id, 'name', m.name,
        'pot_id', c.pot_id, 'pot_name', pt.name,
        -- this collector's share of today's dues for their pot
        'pot_amount', (select coalesce(sum(l.amount), 0) from public.ledger_entries l
                       where l.meeting_id = p_meeting and l.kind = 'contribution_due' and l.reverses_entry_id is null
                         and l.pot_id is not distinct from c.pot_id)
                      / greatest(1, coalesce(pt.collectors_per_meeting, (select collectors_per_meeting from g))),
        'payouts', coalesce((
          select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'method', p.method,
                                              'reversed', p.id in (select id from reversed),
                                              'confirmed', exists (select 1 from public.payout_confirmations pc
                                                                   where pc.payout_entry_id = p.id))
                           order by p.recorded_at)
          from le p where p.slot_id = s.id and p.kind = 'payout' and p.reverses_entry_id is null), '[]'::jsonb)
      ) order by c.pot_id nulls first, s.position)
      from public.cycle_slots s join public.members m on m.id = s.member_id
      join public.cycles c on c.id = s.cycle_id left join public.pots pt on pt.id = c.pot_id
      where s.meeting_id = p_meeting), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'hands', m.hands, 'status', m.status,
        'due_today', coalesce(per.due_today, 0),
        'paid_today', coalesce(per.paid_today, 0),
        'owing_before', coalesce(per.owing_before, 0),
        'dues', coalesce((
          select jsonb_agg(jsonb_build_object('pot', pt.name, 'amount', l.amount) order by pt.name nulls first)
          from public.ledger_entries l left join public.pots pt on pt.id = l.pot_id
          where l.meeting_id = p_meeting and l.member_id = m.id and l.kind = 'contribution_due' and l.reverses_entry_id is null), '[]'::jsonb),
        'fines_paid_today', coalesce(tt.fines_paid_today, 0),
        'loans_paid_today', coalesce(tt.loans_paid_today, 0),
        'attendance', (select a.status from public.attendance a where a.meeting_id = p_meeting and a.member_id = m.id),
        'payments', coalesce((
          select jsonb_agg(jsonb_build_object('id', l.id, 'amount', l.amount, 'method', l.method,
                                              'momo_ref', l.momo_ref, 'at', coalesce(l.client_recorded_at, l.recorded_at),
                                              'reversed', l.id in (select id from reversed))
                           order by l.recorded_at)
          from le l where l.member_id = m.id and l.meeting_id = p_meeting
            and l.kind = 'contribution_paid' and l.reverses_entry_id is null), '[]'::jsonb),
        'fines', coalesce((
          select jsonb_agg(jsonb_build_object('id', fb.id, 'type', fb.type, 'balance', fb.balance) order by fb.created_at)
          from public.fine_balances fb where fb.member_id = m.id and fb.balance > 0), '[]'::jsonb),
        'loans', coalesce((
          select jsonb_agg(jsonb_build_object('id', lb.id, 'balance', lb.balance, 'due_date', lb.due_date, 'overdue', lb.overdue)
                           order by lb.due_date)
          from public.loan_balances lb where lb.member_id = m.id and lb.status = 'active' and lb.balance > 0), '[]'::jsonb)
      ) order by lower(m.name))
      from mem m left join per on per.member_id = m.id left join today_other tt on tt.member_id = m.id), '[]'::jsonb)
  )
  from mt
$$;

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
  select id into cyc from public.cycles where group_id = g.id and status in ('active', 'draft') and pot_id is null order by status limit 1;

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
    where c.group_id = g.id and c.status = 'active' and c.pot_id is null and s.meeting_id is null and not s.collected_before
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
        'meeting_date', mt.date, 'collected_before', s.collected_before, 'cycle_status', c.status, 'pot', p.name)
        order by c.pot_id nulls first, s.position)
      from public.cycle_slots s join public.cycles c on c.id = s.cycle_id
      left join public.pots p on p.id = c.pot_id
      left join public.meetings mt on mt.id = s.meeting_id
      where s.member_id = mem.id and (c.id = cyc or (c.pot_id is not null and c.status in ('active', 'draft')))), '[]'::jsonb),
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
        from le e order by e.recorded_at desc limit 60) x), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'amount', c.amount, 'method', c.method, 'reference', c.reference,
                                          'status', c.status, 'claimed_at', c.claimed_at) order by c.claimed_at desc)
      from (select * from public.payment_claims where member_id = mem.id order by claimed_at desc limit 10) c), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;
