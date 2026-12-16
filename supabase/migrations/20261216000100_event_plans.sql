-- Event planner: from the type of event and the number of guests, NkapBook prepares a budget (items with
-- quantities and the group's own prices), a share per member, and dated jobs. Items become spending lines
-- when bought, or gifts in kind when a member brings them.

alter table public.social_events
  add column guests int check (guests between 1 and 10000),
  add column margin_pct smallint not null default 10 check (margin_pct between 0 and 50);
grant update (guests, margin_pct) on public.social_events to authenticated;

-- The group's own prices, reused by every plan ("a crate of beer costs ...").
create table public.group_prices (
  group_id uuid not null references public.groups (id),
  item_key text not null check (item_key ~ '^[a-z_]{1,40}$'),
  unit_price bigint not null check (unit_price >= 0),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  primary key (group_id, item_key)
);

create table public.event_plan_items (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id),
  event_id uuid not null,
  item_key text check (item_key ~ '^[a-z_]{1,40}$'),
  label text not null check (char_length(label) between 1 and 120),
  unit text not null default '' check (char_length(unit) <= 40),
  quantity numeric(10, 2) not null default 1 check (quantity >= 0),
  unit_price bigint not null default 0 check (unit_price >= 0),
  mode text not null default 'buy' check (mode in ('buy', 'handover')),
  sort int not null default 0,
  spent_entry_id uuid references public.ledger_entries (id),  -- the spending line (or handover) when bought
  gift_id uuid references public.event_gifts (id),             -- when a member brings it instead
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (group_id, event_id) references public.social_events (group_id, id)
);
create index event_plan_items_event on public.event_plan_items (event_id);

create table public.event_tasks (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id),
  event_id uuid not null,
  task_key text check (task_key ~ '^[a-z_]{1,40}$'),
  label text not null check (char_length(label) between 1 and 200),
  due_date date,
  member_id uuid,
  done_at timestamptz,
  sort int not null default 0,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (group_id, event_id) references public.social_events (group_id, id),
  foreign key (group_id, member_id) references public.members (group_id, id)
);
create index event_tasks_event on public.event_tasks (event_id);

do $$
declare t text;
begin
  foreach t in array array['group_prices', 'event_plan_items', 'event_tasks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert on public.%I to authenticated', t);
    execute format('create policy %1$s_read on public.%1$I for select to authenticated
      using (private.can_read_group(group_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated
      with check (private.is_group_official(group_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated
      using (private.is_group_official(group_id)) with check (private.is_group_official(group_id))', t);
  end loop;
end $$;
create trigger audit_event_plan_items after insert or update or delete on public.event_plan_items
  for each row execute function private.audit_row();
create trigger audit_event_tasks after insert or update or delete on public.event_tasks
  for each row execute function private.audit_row();
-- upsert from the app sets every column, so it needs all of them (the policy still checks the group)
grant update (group_id, item_key, unit_price, updated_by, updated_at) on public.group_prices to authenticated;
grant update (label, unit, quantity, unit_price, sort, spent_entry_id, gift_id, removed_at) on public.event_plan_items to authenticated;
grant update (label, due_date, member_id, done_at, sort, removed_at) on public.event_tasks to authenticated;

-- A plan item may only point at this event's own spending line, handover or gift.
create or replace function private.plan_item_links()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.spent_entry_id is not null and not exists (
    select 1 from public.ledger_entries l where l.id = new.spent_entry_id and l.event_id = new.event_id
      and l.kind in ('event_expense', 'event_payout')) then
    raise exception 'spending line not found';
  end if;
  if new.gift_id is not null and not exists (
    select 1 from public.event_gifts gf where gf.id = new.gift_id and gf.event_id = new.event_id) then
    raise exception 'gift not found';
  end if;
  return new;
end;
$$;
create trigger plan_item_links before insert or update on public.event_plan_items
  for each row execute function private.plan_item_links();

-- Ask members for their share once the budget is agreed: an "event due" line for each member given,
-- skipping members who already have one for this event.
create or replace function public.add_event_dues(p_event uuid, p_amounts jsonb)
returns int language plpgsql set search_path = ''
as $$
declare
  ev public.social_events;
  n int;
begin
  select * into ev from public.social_events where id = p_event;
  if ev.id is null or not private.is_group_official(ev.group_id) then raise exception 'not allowed'; end if;
  if ev.closed_at is not null then raise exception 'this event is closed'; end if;
  insert into public.ledger_entries (id, group_id, member_id, event_id, account, kind, amount, recorded_by)
  select gen_random_uuid(), ev.group_id, (e ->> 'member_id')::uuid, ev.id, 'social', 'event_due', (e ->> 'amount')::bigint, auth.uid()
  from jsonb_array_elements(coalesce(p_amounts, '[]'::jsonb)) e
  where (e ->> 'amount')::bigint > 0
    and not exists (select 1 from public.ledger_entries l
                    where l.event_id = ev.id and l.member_id = (e ->> 'member_id')::uuid and l.kind = 'event_due');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.add_event_dues from public, anon;
grant execute on function public.add_event_dues to authenticated;
