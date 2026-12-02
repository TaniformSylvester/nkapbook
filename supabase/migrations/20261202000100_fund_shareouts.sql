-- End-of-year share-out of the savings fund.
-- A share-out is recorded as ordinary ledger entries (a fund withdrawal per member, and a loan repayment
-- where a loan is taken from their share), plus one row here that marks where the next year's savings start.

create table public.fund_shareouts (
  id uuid primary key,
  group_id uuid not null references public.groups (id),
  method text not null check (method in ('savings', 'equal')),
  total bigint not null check (total >= 0),
  members int not null check (members >= 0),
  done_at timestamptz not null default now(),
  done_by uuid not null references auth.users (id)
);
create index fund_shareouts_group on public.fund_shareouts (group_id, done_at desc);

alter table public.fund_shareouts enable row level security;
revoke all on public.fund_shareouts from anon, authenticated;
grant select, insert on public.fund_shareouts to authenticated;
create policy fund_shareouts_read on public.fund_shareouts for select to authenticated
  using (private.can_read_group(group_id));
create policy fund_shareouts_insert on public.fund_shareouts for insert to authenticated
  with check (private.is_group_official(group_id) and done_by = (select auth.uid()));
create trigger fund_shareouts_no_update before update or delete on public.fund_shareouts
  for each row execute function private.ledger_immutable();
create trigger audit_fund_shareouts after insert on public.fund_shareouts
  for each row execute function private.audit_row();

-- Records the share-out and its entries together: all of it, or nothing. Safe to send twice (same id).
create or replace function public.record_shareout(
  p_id uuid, p_group uuid, p_method text, p_total bigint, p_members int, p_ops jsonb
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  res jsonb;
  bad jsonb;
begin
  if not private.is_group_official(p_group) then raise exception 'not allowed'; end if;
  if exists (select 1 from public.fund_shareouts where id = p_id) then
    return jsonb_build_object('status', 'already_recorded');
  end if;
  if exists (select 1 from jsonb_array_elements(p_ops) o
             where o ->> 'type' not in ('fund_withdrawal', 'loan_repayment')
                or (o ->> 'type' = 'fund_withdrawal' and (o ->> 'group_id')::uuid is distinct from p_group)) then
    raise exception 'a share-out only withdraws savings and settles loans of this group';
  end if;
  if exists (select 1 from jsonb_array_elements(p_ops) o join public.loans l on l.id = (o ->> 'loan_id')::uuid
             where o ->> 'type' = 'loan_repayment' and l.group_id <> p_group) then
    raise exception 'a share-out only withdraws savings and settles loans of this group';
  end if;
  insert into public.fund_shareouts (id, group_id, method, total, members, done_by)
  values (p_id, p_group, p_method, p_total, p_members, auth.uid());
  res := public.sync_ops(p_ops);
  select r into bad from jsonb_array_elements(res) r where not (r ->> 'ok')::boolean limit 1;
  if bad is not null then raise exception 'share-out not recorded: %', bad ->> 'error'; end if;
  return jsonb_build_object('status', 'ok', 'results', res);
end;
$$;
revoke all on function public.record_shareout(uuid, uuid, text, bigint, int, jsonb) from public, anon;
grant execute on function public.record_shareout(uuid, uuid, text, bigint, int, jsonb) to authenticated;
