-- Which members were sent a WhatsApp receipt for which meeting (sent by an official, in their own name).
create table public.receipt_log (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  member_id uuid not null,
  meeting_id uuid not null,
  sent_by uuid not null references auth.users (id),
  sent_at timestamptz not null default now(),
  foreign key (group_id, member_id) references public.members (group_id, id),
  foreign key (group_id, meeting_id) references public.meetings (group_id, id)
);
create index receipt_log_meeting on public.receipt_log (meeting_id, member_id);

alter table public.receipt_log enable row level security;
revoke all on public.receipt_log from anon, authenticated;
grant select, insert on public.receipt_log to authenticated;
create policy receipt_log_read on public.receipt_log for select to authenticated
  using (private.can_read_group(group_id));
create policy receipt_log_insert on public.receipt_log for insert to authenticated
  with check (private.is_group_official(group_id) and sent_by = (select auth.uid()));
