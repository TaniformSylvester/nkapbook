-- A member's payment record in their group, for their private link: at how many meetings they were up to date
-- with their contributions, and how many meetings in a row. "Up to date" at a meeting = everything due up to that
-- meeting was paid by that meeting (paying ahead counts; a late payment counts at the meeting it was recorded).
-- Read by the server only (service role), after member_view has checked the link.

create or replace function public.member_record(p_token text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  l public.member_links;
  res jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,64}$' then return null; end if;
  l := private.link_member(p_token);
  if l.id is null or l.revoked_at is not null then return null; end if;

  with le as (
    select e.kind, case when e.reverses_entry_id is null then e.amount else -e.amount end as net,
           coalesce(mt.date, (e.recorded_at at time zone 'Africa/Douala')::date) as on_date
    from public.ledger_entries e left join public.meetings mt on mt.id = e.meeting_id
    where e.member_id = l.member_id and e.kind in ('contribution_due', 'contribution_paid')
  ),
  -- the meetings at which this member had a contribution due (a due later cancelled leaves no meeting)
  days as (
    select on_date from le where kind = 'contribution_due' group by on_date having sum(net) > 0
  ),
  per_day as (
    select d.on_date,
           (select coalesce(sum(net), 0) from le where kind = 'contribution_paid' and le.on_date <= d.on_date)
             >= (select coalesce(sum(net), 0) from le where kind = 'contribution_due' and le.on_date <= d.on_date) as ok
    from days d
  ),
  ranked as (
    select ok, row_number() over (order by on_date desc) as rn from per_day
  )
  select jsonb_build_object(
    'group_id', (select group_id from public.members where id = l.member_id),
    'meetings', (select count(*) from per_day),
    'on_time', (select count(*) from per_day where ok),
    -- meetings in a row, counting back from the latest, at which the member was up to date
    'streak', coalesce((select min(rn) - 1 from ranked where not ok), (select count(*) from per_day)),
    'since', (select min(on_date) from per_day)
  ) into res;
  return res;
end;
$$;
revoke all on function public.member_record(text) from public, anon, authenticated;
grant execute on function public.member_record(text) to service_role;
