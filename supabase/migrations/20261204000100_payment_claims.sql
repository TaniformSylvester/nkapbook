-- "I've paid by MoMo": a member reports a payment on their private link; an official confirms it.
-- Only a confirmed claim becomes a contribution payment in the ledger, so nobody can mark themselves paid.

create type public.claim_status as enum ('pending', 'confirmed', 'rejected');

create table public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  member_id uuid not null,
  amount bigint not null check (amount > 0 and amount <= 100000000),
  method public.pay_method not null check (method in ('mtn_momo', 'orange_money', 'bank', 'other')),
  reference text not null check (char_length(trim(reference)) between 4 and 64),
  status public.claim_status not null default 'pending',
  claimed_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users (id),
  entry_id uuid references public.ledger_entries (id),
  foreign key (group_id, member_id) references public.members (group_id, id)
);
create index payment_claims_group on public.payment_claims (group_id, status, claimed_at desc);
create index payment_claims_member on public.payment_claims (member_id, claimed_at desc);
-- the same transaction ID can't be claimed twice in a group (unless it was turned down)
create unique index payment_claims_ref on public.payment_claims (group_id, lower(trim(reference))) where status <> 'rejected';

alter table public.payment_claims enable row level security;
revoke all on public.payment_claims from anon, authenticated;
grant select on public.payment_claims to authenticated;
create policy payment_claims_read on public.payment_claims for select to authenticated
  using (private.can_read_group(group_id));
create trigger audit_payment_claims after insert or update on public.payment_claims
  for each row execute function private.audit_row();

-- Called by the server for the member's private link (service role only). Returns a status word.
create or replace function public.claim_payment(p_token text, p_amount bigint, p_method public.pay_method, p_ref text, p_ip text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  l public.member_links;
  mem public.members;
  ref text := trim(coalesce(p_ref, ''));
begin
  if not private.hit_rate_limit('link_ip', coalesce(p_ip, '?'), 120, 600) then return 'rate_limited'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,64}$' then return 'not_found'; end if;
  if not private.hit_rate_limit('claim_token', p_token, 10, 86400) then return 'rate_limited'; end if;
  l := private.link_member(p_token);
  if l.id is null or l.revoked_at is not null then return 'not_found'; end if;
  select * into mem from public.members where id = l.member_id;
  if mem.status <> 'active' then return 'not_found'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 or p_method not in ('mtn_momo', 'orange_money', 'bank', 'other')
     or char_length(ref) < 4 or char_length(ref) > 64 then
    return 'invalid';
  end if;
  if exists (select 1 from public.payment_claims where group_id = mem.group_id and lower(trim(reference)) = lower(ref) and status <> 'rejected')
     or exists (select 1 from public.ledger_entries where group_id = mem.group_id and lower(trim(momo_ref)) = lower(ref)) then
    return 'duplicate';
  end if;
  if (select count(*) from public.payment_claims where member_id = mem.id and status = 'pending') >= 5 then return 'too_many'; end if;
  insert into public.payment_claims (group_id, member_id, amount, method, reference)
  values (mem.group_id, mem.id, p_amount, p_method, ref);
  return 'ok';
end;
$$;
revoke all on function public.claim_payment(text, bigint, public.pay_method, text, text) from public, anon, authenticated;
grant execute on function public.claim_payment(text, bigint, public.pay_method, text, text) to service_role;

-- An official confirms (the money arrived) or turns down a claim. Confirming records the contribution
-- payment, at the group's open meeting if there is one.
create or replace function public.decide_claim(p_claim uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  c public.payment_claims;
  mt uuid;
  eid uuid := gen_random_uuid();
begin
  select * into c from public.payment_claims where id = p_claim for update;
  if c.id is null or not private.is_group_official(c.group_id) then raise exception 'not allowed'; end if;
  if c.status <> 'pending' then return 'already_decided'; end if;
  if p_accept then
    select id into mt from public.meetings where group_id = c.group_id and status = 'open' order by date desc limit 1;
    insert into public.ledger_entries (id, group_id, member_id, meeting_id, account, kind, amount, method, momo_ref, note, recorded_by)
    values (eid, c.group_id, c.member_id, mt, 'njangi', 'contribution_paid', c.amount, c.method, c.reference,
            'Reported by the member on their link', auth.uid());
    update public.payment_claims set status = 'confirmed', decided_at = now(), decided_by = auth.uid(), entry_id = eid where id = c.id;
  else
    update public.payment_claims set status = 'rejected', decided_at = now(), decided_by = auth.uid() where id = c.id;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.decide_claim(uuid, boolean) from public, anon;
grant execute on function public.decide_claim(uuid, boolean) to authenticated;

-- The member's link shows their last claims and whether they were confirmed.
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
        from le e order by e.recorded_at desc limit 60) x), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'amount', c.amount, 'method', c.method, 'reference', c.reference,
                                          'status', c.status, 'claimed_at', c.claimed_at) order by c.claimed_at desc)
      from (select * from public.payment_claims where member_id = mem.id order by claimed_at desc limit 10) c), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;
