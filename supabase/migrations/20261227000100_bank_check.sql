-- Bank check: a deposit slip can be faked, so a bank payment only counts once it is matched to a deposit
-- that an official saw in the group's own account (statement, passbook, SMS alert or bank app).
--   * every member gets a short code (NK-07) to write on their deposit slip
--   * members report bank deposits with the slip number, date, branch and a photo
--   * officials enter the deposits they see in the account; one deposit can pay for one contribution only
-- Adds tables and functions. It doesn't change any existing member, payment or claim.

-- ---------------------------------------------------------------------------
-- Member codes
-- ---------------------------------------------------------------------------
create table public.member_pay_codes (
  member_id uuid primary key references public.members (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  n int not null check (n > 0),
  unique (group_id, n)
);
alter table public.member_pay_codes enable row level security;
revoke all on public.member_pay_codes from anon, authenticated;
grant select on public.member_pay_codes to authenticated;
create policy member_pay_codes_read on public.member_pay_codes for select to authenticated
  using (private.can_read_group(group_id));

insert into public.member_pay_codes (member_id, group_id, n)
select id, group_id, row_number() over (partition by group_id order by created_at, name, id) from public.members;

create or replace function private.give_pay_code()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pay_code:' || new.group_id::text, 0));
  insert into public.member_pay_codes (member_id, group_id, n)
  values (new.id, new.group_id, (select coalesce(max(n), 0) + 1 from public.member_pay_codes where group_id = new.group_id));
  return new;
end;
$$;
create trigger members_pay_code after insert on public.members
  for each row execute function private.give_pay_code();

-- The member's own code, for their private link (service role only).
create or replace function public.member_pay_code(p_token text)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  l public.member_links;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{40,64}$' then return null; end if;
  l := private.link_member(p_token);
  if l.id is null or l.revoked_at is not null then return null; end if;
  return (select n from public.member_pay_codes where member_id = l.member_id);
end;
$$;
revoke all on function public.member_pay_code(text) from public, anon, authenticated;
grant execute on function public.member_pay_code(text) to service_role;

-- ---------------------------------------------------------------------------
-- What the member says is on the slip
-- ---------------------------------------------------------------------------
alter table public.payment_claims
  add column paid_on date,
  add column branch text check (char_length(branch) <= 80),
  add column photo_path text check (char_length(photo_path) <= 200);

-- Same checks and limits as claim_payment. Returns { result, claim_id, group_id }.
create or replace function public.claim_bank_payment(p_token text, p_amount bigint, p_ref text, p_paid_on date, p_branch text, p_ip text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  res text;
  c public.payment_claims;
  today date := (now() at time zone 'Africa/Douala')::date;
begin
  -- one day of slack: some groups live east of Cameroon
  if p_paid_on is not null and (p_paid_on > today + 1 or p_paid_on < today - 366) then
    return jsonb_build_object('result', 'bad_date');
  end if;
  res := public.claim_payment(p_token, p_amount, 'bank', p_ref, p_ip);
  if res <> 'ok' then return jsonb_build_object('result', res); end if;
  update public.payment_claims set paid_on = p_paid_on, branch = nullif(left(trim(coalesce(p_branch, '')), 80), '')
  where member_id = (private.link_member(p_token)).member_id and lower(trim(reference)) = lower(trim(p_ref)) and status = 'pending'
  returning * into c;
  return jsonb_build_object('result', 'ok', 'claim_id', c.id, 'group_id', c.group_id);
end;
$$;
revoke all on function public.claim_bank_payment(text, bigint, text, date, text, text) from public, anon, authenticated;
grant execute on function public.claim_bank_payment(text, bigint, text, date, text, text) to service_role;

-- Slip photos: a private bucket, one folder per group. The server uploads; the group's officials can look.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('slips', 'slips', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy slips_official_read on storage.objects for select to authenticated
  using (bucket_id = 'slips' and private.is_group_official(private.receipt_group(name)));

-- ---------------------------------------------------------------------------
-- Deposits an official saw in the group's account
-- ---------------------------------------------------------------------------
create table public.bank_deposits (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id),
  amount bigint not null check (amount > 0 and amount <= 100000000),
  deposited_on date not null,
  reference text check (char_length(trim(reference)) between 1 and 64),
  depositor text check (char_length(depositor) <= 120),
  entry_id uuid references public.ledger_entries (id),  -- the contribution this deposit paid for
  matched_by uuid references auth.users (id),
  matched_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);
create index bank_deposits_group on public.bank_deposits (group_id, deposited_on desc);
create unique index bank_deposits_ref on public.bank_deposits (group_id, lower(trim(reference))) where reference is not null;

alter table public.bank_deposits enable row level security;
revoke all on public.bank_deposits from anon, authenticated;
grant select, delete on public.bank_deposits to authenticated;
grant insert (id, group_id, amount, deposited_on, reference, depositor) on public.bank_deposits to authenticated;
create policy bank_deposits_read on public.bank_deposits for select to authenticated
  using (private.can_read_group(group_id));
create policy bank_deposits_insert on public.bank_deposits for insert to authenticated
  with check (private.is_group_official(group_id) and created_by = auth.uid()
              and deposited_on <= (now() at time zone 'Africa/Douala')::date + 1);
-- a deposit that already paid for something stays
create policy bank_deposits_delete on public.bank_deposits for delete to authenticated
  using (private.is_group_official(group_id) and entry_id is null);
create trigger audit_bank_deposits after insert or update or delete on public.bank_deposits
  for each row execute function private.audit_row();

-- "free" = not used yet, or the payment it was used for was corrected (reversed) afterwards.
create view public.bank_deposit_list with (security_invoker = true) as
select d.id, d.group_id, d.amount, d.deposited_on, d.reference, d.depositor, d.entry_id, d.created_at, e.member_id,
  (d.entry_id is null or exists (select 1 from public.ledger_entries r where r.reverses_entry_id = d.entry_id)) as free
from public.bank_deposits d left join public.ledger_entries e on e.id = d.entry_id;
revoke all on public.bank_deposit_list from anon, authenticated;
grant select on public.bank_deposit_list to authenticated;

-- Use a deposit to confirm a member's claim, or record it for a member who didn't report it.
create or replace function public.match_deposit(p_deposit uuid, p_claim uuid, p_member uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  d public.bank_deposits;
  c public.payment_claims;
  who uuid;
  mt uuid;
  eid uuid := gen_random_uuid();
begin
  select * into d from public.bank_deposits where id = p_deposit for update;
  if d.id is null or not private.is_group_official(d.group_id) then raise exception 'not allowed'; end if;
  if d.entry_id is not null and not exists (select 1 from public.ledger_entries r where r.reverses_entry_id = d.entry_id) then
    return 'already_used';
  end if;
  if p_claim is not null then
    select * into c from public.payment_claims where id = p_claim and group_id = d.group_id for update;
    if c.id is null then raise exception 'not allowed'; end if;
    if c.status <> 'pending' then return 'already_decided'; end if;
    if c.method <> 'bank' then return 'not_bank'; end if;
    if c.amount <> d.amount then return 'amount_differs'; end if;
    who := c.member_id;
  else
    select id into who from public.members where id = p_member and group_id = d.group_id and status = 'active';
    if who is null then raise exception 'not allowed'; end if;
    -- they did report it: settle that claim too, so it can't be confirmed a second time
    select * into c from public.payment_claims
    where member_id = who and status = 'pending' and method = 'bank' and amount = d.amount
    order by claimed_at limit 1 for update;
  end if;
  select id into mt from public.meetings where group_id = d.group_id and status = 'open' order by date desc limit 1;
  insert into public.ledger_entries (id, group_id, member_id, meeting_id, account, kind, amount, method, momo_ref, note, recorded_by)
  values (eid, d.group_id, who, mt, 'njangi', 'contribution_paid', d.amount, 'bank', coalesce(c.reference, d.reference),
          'Matched to a deposit in the group''s account', auth.uid());
  update public.bank_deposits set entry_id = eid, matched_by = auth.uid(), matched_at = now() where id = d.id;
  if c.id is not null then
    update public.payment_claims set status = 'confirmed', decided_at = now(), decided_by = auth.uid(), entry_id = eid where id = c.id;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.match_deposit(uuid, uuid, uuid) from public, anon;
grant execute on function public.match_deposit(uuid, uuid, uuid) to authenticated;

-- A bank claim can't be confirmed on the slip alone any more: it needs a matching deposit.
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
  if p_accept and c.method = 'bank' then return 'needs_deposit'; end if;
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
