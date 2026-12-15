-- Group events: an end-of-year party, an anniversary, a funeral delegation, a visit to a sick member.
-- Each event gets a date, a place and a note; officials record what was spent (with an optional receipt
-- photo), what members brought in kind, and who came. Closing the event shows collected − spent = balance,
-- and the balance either goes back to the savings fund or stays in the social account for the next event.

-- ---------------------------------------------------------------------------
-- Event details
-- ---------------------------------------------------------------------------
-- An event doesn't have to be a collection (the party may be paid from the social account).
alter table public.social_events drop constraint if exists social_events_default_amount_check;
alter table public.social_events add constraint social_events_default_amount_check check (default_amount >= 0);

alter table public.social_events
  add column event_date date,
  add column place text check (char_length(place) <= 120),
  add column note text check (char_length(note) <= 500),
  add column closed_at timestamptz,
  add column closed_by uuid references auth.users (id),
  add column balance_to text check (balance_to in ('fund', 'carry')),
  -- the two ledger lines that moved the balance to the savings fund, so reopening can undo them
  add column transfer_entry_id uuid references public.ledger_entries (id),
  add column fund_entry_id uuid references public.ledger_entries (id);

grant update (title, due_date, event_date, place, note) on public.social_events to authenticated;

drop function if exists public.create_event(uuid, uuid, text, public.event_kind, bigint, date, uuid, jsonb);
create or replace function public.create_event(
  p_id uuid, p_group uuid, p_title text, p_kind public.event_kind, p_default bigint,
  p_due date, p_for_member uuid, p_amounts jsonb,
  p_event_date date default null, p_place text default null, p_note text default null
) returns uuid language plpgsql set search_path = ''
as $$
begin
  if not private.is_group_official(p_group) then raise exception 'not allowed'; end if;
  if exists (select 1 from public.social_events where id = p_id) then return p_id; end if;
  insert into public.social_events (id, group_id, title, kind, default_amount, due_date, for_member_id, created_by,
                                    event_date, place, note)
  values (p_id, p_group, p_title, p_kind, coalesce(p_default, 0), p_due, p_for_member, auth.uid(),
          p_event_date, nullif(trim(p_place), ''), nullif(trim(p_note), ''));
  insert into public.ledger_entries (id, group_id, member_id, event_id, account, kind, amount, recorded_by)
  select gen_random_uuid(), p_group, (e ->> 'member_id')::uuid, p_id, 'social', 'event_due', (e ->> 'amount')::bigint, auth.uid()
  from jsonb_array_elements(coalesce(p_amounts, '[]'::jsonb)) e
  where (e ->> 'amount')::bigint > 0;
  return p_id;
end;
$$;
revoke all on function public.create_event from public, anon;
grant execute on function public.create_event to authenticated;

-- ---------------------------------------------------------------------------
-- Spending lines: ledger entries on the social account, with no member.
-- ---------------------------------------------------------------------------
alter table public.ledger_entries add column receipt_path text check (char_length(receipt_path) <= 200);
alter table public.ledger_entries drop constraint member_required;
alter table public.ledger_entries add constraint member_required
  check (kind in ('fund_deposit', 'fund_withdrawal', 'event_expense') or member_id is not null);

create or replace function public.add_event_expense(
  p_id uuid, p_event uuid, p_label text, p_amount bigint, p_method public.pay_method, p_receipt text default null
) returns uuid language plpgsql set search_path = ''
as $$
declare ev public.social_events;
begin
  select * into ev from public.social_events where id = p_event;
  if ev.id is null or not private.is_group_official(ev.group_id) then raise exception 'not allowed'; end if;
  if exists (select 1 from public.ledger_entries where id = p_id) then return p_id; end if;
  if ev.closed_at is not null then raise exception 'this event is closed'; end if;
  if char_length(coalesce(trim(p_label), '')) not between 1 and 120 then raise exception 'say what the money was spent on'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'amount must be more than 0'; end if;
  if p_receipt is not null and p_receipt not like ev.group_id::text || '/' || ev.id::text || '/%' then
    raise exception 'receipt photo not found';
  end if;
  insert into public.ledger_entries (id, group_id, event_id, account, kind, amount, method, note, receipt_path, recorded_by)
  values (p_id, ev.group_id, ev.id, 'social', 'event_expense', p_amount, p_method, trim(p_label), p_receipt, auth.uid());
  return p_id;
end;
$$;
revoke all on function public.add_event_expense from public, anon;
grant execute on function public.add_event_expense to authenticated;

-- ---------------------------------------------------------------------------
-- Contributions in kind ("Ma Grace brings 2 crates of drinks"): recorded, never counted as money.
-- ---------------------------------------------------------------------------
create table public.event_gifts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id),
  event_id uuid not null,
  member_id uuid not null,
  description text not null check (char_length(description) between 1 and 200),
  removed_at timestamptz,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (group_id, event_id) references public.social_events (group_id, id),
  foreign key (group_id, member_id) references public.members (group_id, id)
);
create index event_gifts_event on public.event_gifts (event_id);

-- ---------------------------------------------------------------------------
-- Attendance at the event (same statuses as meetings)
-- ---------------------------------------------------------------------------
create table public.event_attendance (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id),
  event_id uuid not null,
  member_id uuid not null,
  status public.attendance_status not null,
  recorded_by uuid references auth.users (id),
  recorded_at timestamptz not null default now(),
  unique (event_id, member_id),
  foreign key (group_id, event_id) references public.social_events (group_id, id),
  foreign key (group_id, member_id) references public.members (group_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['event_gifts', 'event_attendance'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert on public.%I to authenticated', t);
    execute format('create policy %1$s_read on public.%1$I for select to authenticated
      using (private.can_read_group(group_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated
      with check (private.is_group_official(group_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated
      using (private.is_group_official(group_id)) with check (private.is_group_official(group_id))', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I
      for each row execute function private.audit_row()', t);
  end loop;
end $$;
grant update (removed_at) on public.event_gifts to authenticated;
grant update (status, recorded_by, recorded_at) on public.event_attendance to authenticated;

create or replace function public.set_event_attendance(p_event uuid, p_member uuid, p_status public.attendance_status)
returns void language plpgsql set search_path = ''
as $$
declare ev public.social_events;
begin
  select * into ev from public.social_events where id = p_event;
  if ev.id is null or not private.is_group_official(ev.group_id) then raise exception 'not allowed'; end if;
  insert into public.event_attendance (group_id, event_id, member_id, status, recorded_by)
  values (ev.group_id, ev.id, p_member, p_status, auth.uid())
  on conflict (event_id, member_id) do update
    set status = excluded.status, recorded_by = excluded.recorded_by, recorded_at = now();
end;
$$;
revoke all on function public.set_event_attendance from public, anon;
grant execute on function public.set_event_attendance to authenticated;

-- ---------------------------------------------------------------------------
-- Fines for missing the event, from the group's own "absence" rules (once per member, rule and event).
-- ---------------------------------------------------------------------------
alter table public.fines add column event_id uuid;
alter table public.fines add constraint fines_event_fk
  foreign key (group_id, event_id) references public.social_events (group_id, id);
create unique index fines_event_rule_once on public.fines (event_id, member_id, rule_id)
  where event_id is not null and rule_id is not null;

create or replace function public.apply_event_fines(p_event uuid)
returns int language plpgsql set search_path = ''
as $$
declare
  ev public.social_events;
  g public.groups;
  r public.fine_rules;
  n int := 0;
  k int;
begin
  select * into ev from public.social_events where id = p_event;
  if ev.id is null or not private.is_group_official(ev.group_id) then raise exception 'not allowed'; end if;
  select * into g from public.groups where id = ev.group_id;
  for r in select * from public.fine_rules where group_id = ev.group_id and active and type = 'absence' loop
    with ins as (
      insert into public.fines (id, group_id, member_id, event_id, type, rule_id, note, created_by)
      select gen_random_uuid(), ev.group_id, a.member_id, ev.id, r.type, r.id, left(ev.title, 200), auth.uid()
      from public.event_attendance a where a.event_id = ev.id and a.status = 'absent'
      on conflict (event_id, member_id, rule_id) where event_id is not null and rule_id is not null do nothing
      returning id, member_id
    )
    insert into public.ledger_entries (id, group_id, member_id, fine_id, account, kind, amount, recorded_by)
    select gen_random_uuid(), ev.group_id, ins.member_id, ins.id,
           case when g.fines_go_to_fund then 'fund' else 'njangi' end::public.ledger_account,
           'fine_charged', r.amount, auth.uid()
    from ins;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end;
$$;
revoke all on function public.apply_event_fines from public, anon;
grant execute on function public.apply_event_fines to authenticated;

-- ---------------------------------------------------------------------------
-- Money per event: collected − handed over − spent − moved to the fund = balance left.
-- ---------------------------------------------------------------------------
create or replace view public.event_summary with (security_invoker = true) as
select e.id as event_id, e.group_id,
  (coalesce(sum(l.net) filter (where l.kind = 'event_due'), 0))::bigint as due,
  (coalesce(sum(l.net) filter (where l.kind = 'event_paid'), 0))::bigint as collected,
  (coalesce(sum(l.net) filter (where l.kind = 'event_payout'), 0))::bigint as handed_over,
  (coalesce(sum(l.net) filter (where l.kind = 'event_expense'
     and coalesce(l.reverses_entry_id, l.id) is distinct from e.transfer_entry_id), 0))::bigint as spent,
  (coalesce(sum(l.net) filter (where l.kind = 'event_expense'
     and coalesce(l.reverses_entry_id, l.id) = e.transfer_entry_id), 0))::bigint as moved_to_fund,
  (coalesce(sum(l.net) filter (where l.kind = 'event_paid'), 0)
    - coalesce(sum(l.net) filter (where l.kind in ('event_payout', 'event_expense')), 0))::bigint as balance
from public.social_events e
left join public.ledger_net l on l.event_id = e.id and l.account = 'social'
group by e.id;
revoke all on public.event_summary from anon, authenticated;
grant select on public.event_summary to authenticated;

-- Spending comes out of the social account.
create or replace view public.group_accounts with (security_invoker = true) as
select g.id as group_id,
  (coalesce(sum(l.net) filter (where l.account = 'fund' and l.kind in ('fund_deposit', 'loan_repaid', 'fine_paid', 'bid')), 0)
    - coalesce(sum(l.net) filter (where l.account = 'fund' and l.kind in ('loan_disbursed', 'fund_withdrawal')), 0))::bigint as fund_balance,
  (coalesce(sum(l.net) filter (where l.account = 'social' and l.kind = 'event_paid'), 0)
    - coalesce(sum(l.net) filter (where l.account = 'social' and l.kind in ('event_payout', 'event_expense')), 0))::bigint as social_balance,
  (coalesce(sum(l.net) filter (where l.account = 'njangi' and l.kind in ('contribution_paid', 'fine_paid')), 0)
    - coalesce(sum(l.net) filter (where l.account = 'njangi' and l.kind = 'payout'), 0))::bigint as njangi_cash
from public.groups g
left join public.ledger_net l on l.group_id = g.id
group by g.id;

-- ---------------------------------------------------------------------------
-- Closing and reopening
-- ---------------------------------------------------------------------------
create or replace function public.close_event(p_event uuid, p_balance_to text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  ev public.social_events;
  bal bigint;
  out_id uuid;
  in_id uuid;
begin
  select * into ev from public.social_events where id = p_event for update;
  if ev.id is null or not private.is_group_official(ev.group_id) then raise exception 'not allowed'; end if;
  if ev.closed_at is not null then return null; end if;
  if p_balance_to not in ('fund', 'carry') then raise exception 'choose where the balance goes'; end if;
  select balance into bal from public.event_summary where event_id = ev.id;
  bal := coalesce(bal, 0);
  if p_balance_to = 'fund' and bal > 0 then
    out_id := gen_random_uuid();
    in_id := gen_random_uuid();
    insert into public.ledger_entries (id, group_id, event_id, account, kind, amount, note, recorded_by)
    values (out_id, ev.group_id, ev.id, 'social', 'event_expense', bal, 'Balance to the savings fund', auth.uid());
    insert into public.ledger_entries (id, group_id, event_id, account, kind, amount, note, recorded_by)
    values (in_id, ev.group_id, ev.id, 'fund', 'fund_deposit', bal, left('Balance from event: ' || ev.title, 500), auth.uid());
  end if;
  update public.social_events
  set closed_at = now(), closed_by = auth.uid(), balance_to = p_balance_to,
      transfer_entry_id = out_id, fund_entry_id = in_id
  where id = ev.id;
  return bal;
end;
$$;
revoke all on function public.close_event from public, anon;
grant execute on function public.close_event to authenticated;

create or replace function public.reopen_event(p_event uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare ev public.social_events;
begin
  select * into ev from public.social_events where id = p_event for update;
  if ev.id is null or not private.is_group_official(ev.group_id) then raise exception 'not allowed'; end if;
  if ev.closed_at is null then return; end if;
  -- Undo the move to the savings fund with correcting entries (the ledger is never edited).
  insert into public.ledger_entries (id, group_id, member_id, event_id, account, kind, amount, note,
                                     reverses_entry_id, reason, recorded_by)
  select gen_random_uuid(), o.group_id, o.member_id, o.event_id, o.account, o.kind, o.amount, o.note,
         o.id, 'Event reopened', auth.uid()
  from public.ledger_entries o
  where o.id in (ev.transfer_entry_id, ev.fund_entry_id)
    and not exists (select 1 from public.ledger_entries r where r.reverses_entry_id = o.id);
  update public.social_events
  set closed_at = null, closed_by = null, balance_to = null, transfer_entry_id = null, fund_entry_id = null
  where id = ev.id;
end;
$$;
revoke all on function public.reopen_event from public, anon;
grant execute on function public.reopen_event to authenticated;

-- ---------------------------------------------------------------------------
-- Receipt photos: a private bucket, folder per group. Only that group's officials upload or read;
-- members see them through short-lived signed links made on the server.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function private.receipt_group(p_name text)
returns uuid language sql immutable set search_path = ''
as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;
grant execute on function private.receipt_group(text) to authenticated, service_role;

create policy receipts_official_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and private.is_group_official(private.receipt_group(name)));
create policy receipts_official_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and private.is_group_official(private.receipt_group(name)));

-- ---------------------------------------------------------------------------
-- What a member sees about events on their private page (called by the server after member_view).
-- ---------------------------------------------------------------------------
create or replace function public.member_events(p_token text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  l public.member_links;
  mem public.members;
  res jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,64}$' then return '[]'::jsonb; end if;
  l := private.link_member(p_token);
  if l.id is null or l.revoked_at is not null then return '[]'::jsonb; end if;
  select * into mem from public.members where id = l.member_id;

  select coalesce(jsonb_agg(x.j order by x.sort_on desc), '[]'::jsonb) into res
  from (
    select coalesce(e.event_date, e.due_date, (e.created_at at time zone 'Africa/Douala')::date) as sort_on,
      jsonb_build_object(
        'id', e.id, 'title', e.title, 'kind', e.kind, 'event_date', e.event_date, 'place', e.place,
        'note', e.note, 'due_date', e.due_date, 'closed_at', e.closed_at, 'balance_to', e.balance_to,
        'for_me', e.for_member_id = mem.id,
        'my_due', (select coalesce(sum(n.net) filter (where n.kind = 'event_due'), 0) from public.ledger_net n
                   where n.event_id = e.id and n.member_id = mem.id),
        'my_paid', (select coalesce(sum(n.net) filter (where n.kind = 'event_paid'), 0) from public.ledger_net n
                    where n.event_id = e.id and n.member_id = mem.id),
        'my_gifts', (select coalesce(jsonb_agg(gf.description order by gf.created_at), '[]'::jsonb)
                     from public.event_gifts gf where gf.event_id = e.id and gf.member_id = mem.id and gf.removed_at is null),
        'attendance', (select a.status from public.event_attendance a where a.event_id = e.id and a.member_id = mem.id),
        'report', case when e.closed_at is null then null else jsonb_build_object(
          'collected', s.collected, 'handed_over', s.handed_over, 'spent', s.spent,
          'moved_to_fund', s.moved_to_fund, 'balance', s.balance,
          'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', x2.id, 'label', x2.note, 'amount', x2.amount,
                                                                 'receipt', x2.receipt_path) order by x2.recorded_at), '[]'::jsonb)
                    from public.ledger_entries x2
                    where x2.event_id = e.id and x2.kind = 'event_expense' and x2.reverses_entry_id is null
                      and x2.id is distinct from e.transfer_entry_id
                      and not exists (select 1 from public.ledger_entries r where r.reverses_entry_id = x2.id)),
          'gifts', (select coalesce(jsonb_agg(jsonb_build_object('name', m2.name, 'description', gf.description)
                                              order by gf.created_at), '[]'::jsonb)
                    from public.event_gifts gf join public.members m2 on m2.id = gf.member_id
                    where gf.event_id = e.id and gf.removed_at is null)
        ) end
      ) as j
    from public.social_events e
    join public.event_summary s on s.event_id = e.id
    where e.group_id = mem.group_id
      and (e.closed_at is null or e.closed_at > now() - interval '180 days')
      and e.created_at > now() - interval '18 months'
    order by sort_on desc
    limit 20
  ) x;
  return res;
end;
$$;
revoke all on function public.member_events(text) from public, anon, authenticated;
grant execute on function public.member_events(text) to service_role;
