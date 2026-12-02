-- Phone notifications for officials (Web Push): e.g. "Mary reported a MoMo payment".
-- Free, no phone numbers or emails involved. Each official turns them on per phone.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  created_at timestamptz not null default now(),
  -- only the real push services: the server sends requests to this address
  constraint push_endpoint_known check (
    char_length(endpoint) <= 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
  )
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select on public.push_subscriptions to authenticated;
create policy push_subscriptions_own on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

-- Save this phone for the signed-in user (a phone moves to whoever signs in on it).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth);
end;
$$;
create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = ''
as $$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid() $$;
revoke all on function public.save_push_subscription(text, text, text), public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text), public.remove_push_subscription(text) to authenticated;

-- The server's signing keys (VAPID), created once by the server and never sent to browsers except the public half.
create table private.app_secrets (key text primary key, value jsonb not null, created_at timestamptz not null default now());
revoke all on private.app_secrets from public, anon, authenticated;

create or replace function public.vapid_keys()
returns jsonb language sql stable security definer set search_path = ''
as $$ select value from private.app_secrets where key = 'vapid' $$;
create or replace function public.set_vapid_keys(p_public text, p_private text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  insert into private.app_secrets (key, value) values ('vapid', jsonb_build_object('public', p_public, 'private', p_private))
  on conflict (key) do nothing;
  return (select value from private.app_secrets where key = 'vapid');
end;
$$;

-- Where to send a group alert: the phones of the group's active officials (optionally one user only).
create or replace function public.push_targets(p_group uuid, p_user uuid default null)
returns table (endpoint text, p256dh text, auth text) language sql stable security definer set search_path = ''
as $$
  select s.endpoint, s.p256dh, s.auth
  from public.push_subscriptions s
  where s.user_id in (select m.user_id from public.members m
                      where m.group_id = p_group and m.status = 'active' and m.role <> 'member' and m.user_id is not null)
    and (p_user is null or s.user_id = p_user)
$$;
create or replace function public.drop_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = ''
as $$ delete from public.push_subscriptions where endpoint = p_endpoint $$;

revoke all on function public.vapid_keys(), public.set_vapid_keys(text, text), public.push_targets(uuid, uuid),
  public.drop_push_subscription(text) from public, anon, authenticated;
grant execute on function public.vapid_keys(), public.set_vapid_keys(text, text), public.push_targets(uuid, uuid),
  public.drop_push_subscription(text) to service_role;
