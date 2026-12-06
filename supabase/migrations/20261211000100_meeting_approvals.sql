-- Digital sign-off: after a meeting is closed, officials approve its records in their own name.
-- Approvals are never edited. If records of the meeting change after an approval, it shows as out of date
-- and the official can approve again.

create table public.meeting_approvals (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  meeting_id uuid not null,
  member_id uuid not null,
  role public.member_role not null,
  approved_by uuid not null references auth.users (id),
  approved_at timestamptz not null default now(),
  foreign key (group_id, meeting_id) references public.meetings (group_id, id),
  foreign key (group_id, member_id) references public.members (group_id, id)
);
create index meeting_approvals_meeting on public.meeting_approvals (meeting_id, approved_at desc);
alter table public.meeting_approvals enable row level security;
revoke all on public.meeting_approvals from anon, authenticated;
grant select on public.meeting_approvals to authenticated;
create policy meeting_approvals_read on public.meeting_approvals for select to authenticated
  using (private.can_read_group(group_id));
create trigger meeting_approvals_no_update before update or delete on public.meeting_approvals
  for each row execute function private.ledger_immutable();
create trigger audit_meeting_approvals after insert on public.meeting_approvals
  for each row execute function private.audit_row();

create or replace function public.approve_meeting(p_meeting uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  mt public.meetings;
  me public.members;
begin
  select * into mt from public.meetings where id = p_meeting;
  if mt.id is null or not private.is_group_official(mt.group_id) then raise exception 'not allowed'; end if;
  if mt.status <> 'closed' then raise exception 'approve_open: close the meeting before approving it'; end if;
  select * into me from public.members where group_id = mt.group_id and user_id = auth.uid() and status = 'active' and role <> 'member';
  insert into public.meeting_approvals (group_id, meeting_id, member_id, role, approved_by)
  values (mt.group_id, mt.id, me.id, me.role, auth.uid());
  return 'ok';
end;
$$;
revoke all on function public.approve_meeting(uuid) from public, anon;
grant execute on function public.approve_meeting(uuid) to authenticated;

-- Each official's latest approval of a meeting, and whether the records changed after it.
create view public.meeting_approval_status with (security_invoker = true) as
select distinct on (a.meeting_id, a.member_id)
  a.meeting_id, a.group_id, a.member_id, m.name, a.role, a.approved_by, a.approved_at,
  exists (select 1 from public.ledger_entries e where e.meeting_id = a.meeting_id and e.recorded_at > a.approved_at)
    or exists (select 1 from public.meetings x where x.id = a.meeting_id and x.status <> 'closed') as changed_after
from public.meeting_approvals a join public.members m on m.id = a.member_id
order by a.meeting_id, a.member_id, a.approved_at desc;
revoke all on public.meeting_approval_status from anon, authenticated;
grant select on public.meeting_approval_status to authenticated;
