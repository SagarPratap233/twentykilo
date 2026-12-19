-- v2 Step 14: reminders by web push, and "Report a problem".
create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.user_settings
  add column time_zone text not null default 'Asia/Kolkata',
  add column quiet_from time not null default '22:00',
  add column quiet_to time not null default '07:00';

-- A wrong time zone would make the reminder job fail for everyone, so it is refused when saved
create or replace function public.check_time_zone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform now() at time zone new.time_zone;
  return new;
end;
$$;
create trigger check_time_zone before insert or update of time_zone on public.user_settings
  for each row execute function public.check_time_zone();

create table public.reminder_settings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('meal', 'weigh_in', 'measurements', 'steps_missing')),
  at_time time not null,
  days smallint[] not null default '{0,1,2,3,4,5,6}' check (days <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(days) between 1 and 7), -- 0 = Sunday
  enabled boolean not null default true,
  last_sent_on date, -- the day last sent for, so one reminder goes out once
  primary key (user_id, kind)
);

create table public.push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text text not null check (char_length(text) between 3 and 2000),
  route text check (char_length(route) <= 60),
  app_version text check (char_length(app_version) <= 40),
  platform text check (char_length(platform) <= 200),
  sentry_event_id text check (char_length(sentry_event_id) <= 64),
  created_at timestamptz not null default now()
);

alter table public.reminder_settings enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.feedback enable row level security;
create policy "owner only" on public.reminder_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.push_subscriptions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.feedback for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.reminder_settings, public.push_subscriptions, public.feedback from anon;
grant select, insert, update, delete on public.reminder_settings, public.push_subscriptions to authenticated;
revoke all on public.feedback from authenticated;
grant select, insert on public.feedback to authenticated;

-- One phone belongs to whoever is signed in on it now, even if someone else used it before
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- Reminders due in the last 30 minutes in each user's own time zone, marked as sent in the same step so two
-- runs can't both send one. Skips quiet hours, and anything already done today.
create or replace function public.claim_due_reminders(p_now timestamptz default now())
returns table (user_id uuid, kind text)
language sql
security definer
set search_path = ''
as $$
  with local as (
    select r.user_id, r.kind, r.at_time, r.days, r.last_sent_on, s.quiet_from, s.quiet_to, p_now at time zone s.time_zone as ts
      from public.reminder_settings r
      join public.user_settings s on s.user_id = r.user_id
     where r.enabled and r.kind <> 'steps_missing' -- starts with step tracking (Step 10)
  ), timed as (
    select l.*, (l.ts - l.at_time::interval)::date as due_on from local l
  ), due as (
    select t.* from timed t
     where t.ts - (t.due_on + t.at_time) < interval '30 minutes'
       and extract(dow from t.due_on)::smallint = any (t.days)
       and t.last_sent_on is distinct from t.due_on
       and not case when t.quiet_from <= t.quiet_to then t.ts::time >= t.quiet_from and t.ts::time < t.quiet_to
                    else t.ts::time >= t.quiet_from or t.ts::time < t.quiet_to end
       and not (t.kind = 'weigh_in' and exists (select 1 from public.body_weights b where b.user_id = t.user_id and b.date = t.due_on))
       and not (t.kind = 'measurements' and exists (select 1 from public.measurements m where m.user_id = t.user_id and m.date > t.due_on - 7))
  )
  update public.reminder_settings r
     set last_sent_on = d.due_on
    from due d
   where r.user_id = d.user_id and r.kind = d.kind and r.last_sent_on is distinct from d.due_on
  returning r.user_id, r.kind;
$$;
revoke all on function public.claim_due_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(timestamptz) to service_role;

-- Every 15 minutes. Does nothing until the two Vault secrets exist (see docs/RELEASE.md): project_url and cron_secret.
select cron.schedule('send-reminders', '*/15 * * * *', $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-reminders',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'))
  )
  where (select count(*) from vault.decrypted_secrets where name in ('project_url', 'cron_secret')) = 2;
$cron$);
