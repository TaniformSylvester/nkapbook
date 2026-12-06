-- A payout can be confirmed by the member on their link, or by an official who saw the money handed over
-- ("received in person, witnessed at the meeting"). The record keeps who witnessed it.

alter table public.payout_confirmations add column witnessed_by uuid references auth.users (id);
alter table public.payout_confirmations add constraint payout_conf_via_check
  check ((via = 'member_link' and witnessed_by is null) or (via = 'witnessed' and witnessed_by is not null));

create or replace function public.witness_payout(p_entry uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare e public.ledger_entries;
begin
  select * into e from public.ledger_entries where id = p_entry;
  if e.id is null or not private.is_group_official(e.group_id) then raise exception 'not allowed'; end if;
  if e.kind <> 'payout' or e.reverses_entry_id is not null
     or exists (select 1 from public.ledger_entries r where r.reverses_entry_id = e.id) then
    raise exception 'not a payout';
  end if;
  insert into public.payout_confirmations (payout_entry_id, group_id, member_id, via, witnessed_by)
  values (e.id, e.group_id, e.member_id, 'witnessed', auth.uid())
  on conflict (payout_entry_id) do nothing;
  return 'ok';
end;
$$;
revoke all on function public.witness_payout(uuid) from public, anon;
grant execute on function public.witness_payout(uuid) to authenticated;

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
        -- winning bid for this turn (bidding njangi): taken from the pot, goes to the savings fund
        'bid', (select coalesce(sum(case when b.reverses_entry_id is null then b.amount else -b.amount end), 0)
                from public.ledger_entries b where b.slot_id = s.id and b.kind = 'bid'),
        -- this collector's share of today's dues for their pot
        'pot_amount', (select coalesce(sum(l.amount), 0) from public.ledger_entries l
                       where l.meeting_id = p_meeting and l.kind = 'contribution_due' and l.reverses_entry_id is null
                         and l.pot_id is not distinct from c.pot_id)
                      / greatest(1, coalesce(pt.collectors_per_meeting, (select collectors_per_meeting from g))),
        'payouts', coalesce((
          select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'method', p.method,
                                              'reversed', p.id in (select id from reversed),
                                              'confirmed', exists (select 1 from public.payout_confirmations pc
                                                                   where pc.payout_entry_id = p.id),
                                              'confirmed_via', (select pc.via from public.payout_confirmations pc
                                                                where pc.payout_entry_id = p.id))
                           order by p.recorded_at)
          from le p where p.slot_id = s.id and p.kind = 'payout' and p.reverses_entry_id is null), '[]'::jsonb)
      ) order by c.pot_id nulls first, s.position)
      from public.cycle_slots s join public.members m on m.id = s.member_id
      join public.cycles c on c.id = s.cycle_id left join public.pots pt on pt.id = c.pot_id
      where s.meeting_id = p_meeting), '[]'::jsonb),
    -- bidding cycles that still need a collector at this meeting, and who may bid
    'bidding', coalesce((
      select jsonb_agg(jsonb_build_object(
        'cycle_id', c.id, 'pot_id', c.pot_id, 'pot_name', pt.name,
        'places', coalesce(pt.collectors_per_meeting, (select collectors_per_meeting from g))
                  - (select count(*) from public.cycle_slots x where x.cycle_id = c.id and x.meeting_id = p_meeting),
        'bidders', coalesce((
          select jsonb_agg(jsonb_build_object('member_id', b.member_id, 'name', b.name, 'hands_left', b.n) order by lower(b.name))
          from (select s.member_id, m.name, count(*) as n from public.cycle_slots s join public.members m on m.id = s.member_id
                where s.cycle_id = c.id and s.meeting_id is null and not s.collected_before and m.status = 'active'
                group by s.member_id, m.name) b), '[]'::jsonb)
      ) order by c.pot_id nulls first)
      from public.cycles c left join public.pots pt on pt.id = c.pot_id
      where c.group_id = (select group_id from mt) and c.status = 'active' and c.order_method = 'bidding'
        and (select status from mt) = 'open'), '[]'::jsonb),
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
        'meeting_date', mt.date, 'collected_before', s.collected_before, 'cycle_status', c.status, 'pot', p.name, 'bidding', c.order_method = 'bidding')
        order by c.pot_id nulls first, s.position)
      from public.cycle_slots s join public.cycles c on c.id = s.cycle_id
      left join public.pots p on p.id = c.pot_id
      left join public.meetings mt on mt.id = s.meeting_id
      where s.member_id = mem.id and (c.id = cyc or (c.pot_id is not null and c.status in ('active', 'draft')))), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amount', p.amount, 'method', p.method, 'date', p.on_date,
        'confirmed_at', pc.confirmed_at, 'confirmed_via', pc.via) order by p.on_date desc)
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
