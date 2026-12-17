-- v2 Step 4: AI gateway usage log and limits. Only the ai-parse Edge Function calls Claude; it records every call here.

-- Limits per action and period. Owner-managed (no user access); change a row to change a limit.
create table public.ai_limits (
  action text primary key check (action ~ '^[a-z_]{2,40}$'),
  period text not null check (period in ('day', 'week', 'month')),
  max_calls integer not null check (max_calls between 0 and 1000)
);
alter table public.ai_limits enable row level security; -- no policies: read through ai_quota_status()
revoke all on public.ai_limits from anon, authenticated;
insert into public.ai_limits (action, period, max_calls) values
  ('meal_text', 'day', 30),
  ('meal_image', 'day', 10),
  ('bca', 'month', 4),
  ('import', 'month', 3),
  ('weekly_summary', 'week', 1),
  -- The cheap second step of meal logging: picking the right food from database candidates
  ('meal_match', 'day', 60);

-- One row per AI call. Tokens only: never the user's text or images.
create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  action text not null,
  model text,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  ok boolean, -- null while the call is running; false = failed (does not count against the limit)
  created_at timestamptz not null default now()
);
create index ai_usage_user_action_idx on public.ai_usage (user_id, action, created_at desc);
alter table public.ai_usage enable row level security;
-- Users may read their own usage; writes only through the functions below, so nobody can reset their count
create policy "read own" on public.ai_usage for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;

-- Start of the current period, in India time (where the testers are)
create or replace function public.ai_period_start(p_period text)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc(p_period, now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata'
$$;

-- Checks the limit and records the call in one step. Two calls at once can't both take the last slot:
-- the per-user, per-action lock makes them queue. Returns the usage row id and how many are left after this one.
create or replace function public.consume_ai_quota(p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limit public.ai_limits%rowtype;
  v_used integer;
  v_id bigint;
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;
  select * into v_limit from public.ai_limits where action = p_action;
  if not found then
    raise exception 'TK_AI_UNKNOWN: %', p_action;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_uid::text || ':' || p_action));

  select count(*) into v_used from public.ai_usage
   where user_id = v_uid and action = p_action and ok is distinct from false
     and created_at >= public.ai_period_start(v_limit.period);
  if v_used >= v_limit.max_calls then
    raise exception 'TK_AI_LIMIT: %', p_action;
  end if;

  insert into public.ai_usage (user_id, action) values (v_uid, p_action) returning id into v_id;
  return jsonb_build_object('id', v_id, 'remaining', v_limit.max_calls - v_used - 1, 'period', v_limit.period);
end;
$$;
revoke all on function public.consume_ai_quota(text) from public, anon;
grant execute on function public.consume_ai_quota(text) to authenticated;

-- Fills in the result of a call started by consume_ai_quota (own rows only)
create or replace function public.finish_ai_usage(p_id bigint, p_model text, p_input integer, p_output integer, p_ok boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
     set model = p_model, input_tokens = p_input, output_tokens = p_output, ok = p_ok
   where id = p_id and user_id = auth.uid() and ok is null
$$;
revoke all on function public.finish_ai_usage(bigint, text, integer, integer, boolean) from public, anon;
grant execute on function public.finish_ai_usage(bigint, text, integer, integer, boolean) to authenticated;

-- What's left for each action, for "7 photo logs left today"
create or replace function public.ai_quota_status()
returns table (action text, period text, max_calls integer, remaining integer)
language sql
stable
security definer
set search_path = ''
as $$
  select l.action, l.period, l.max_calls,
         greatest(0, l.max_calls - (
           select count(*)::integer from public.ai_usage u
            where u.user_id = auth.uid() and u.action = l.action and u.ok is distinct from false
              and u.created_at >= public.ai_period_start(l.period)))
    from public.ai_limits l
$$;
revoke all on function public.ai_quota_status() from public, anon;
grant execute on function public.ai_quota_status() to authenticated;
