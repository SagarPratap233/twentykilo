-- Sign-up no longer needs an invite code. The age check and the account limit (app_config.max_accounts) stay.
-- The old invites table is left in place, unused, so nothing is lost.

create or replace function public.enforce_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dob date;
  v_max integer;
  v_min_age integer;
begin
  -- One sign-up at a time, so two people can't both take the last place
  perform pg_advisory_xact_lock(hashtext('twentykilo_signup'));

  select (value #>> '{}')::integer into v_max from public.app_config where key = 'max_accounts';
  select (value #>> '{}')::integer into v_min_age from public.app_config where key = 'min_age_years';

  if (select count(*) from auth.users) >= coalesce(v_max, 5) then
    raise exception 'TK_SIGNUP_FULL: TwentyKilo is full right now.';
  end if;

  begin
    v_dob := (new.raw_user_meta_data ->> 'date_of_birth')::date;
  exception when others then
    v_dob := null;
  end;
  if v_dob is null then
    raise exception 'TK_SIGNUP_DOB: A date of birth is required.';
  end if;
  if v_dob > (current_date - make_interval(years => coalesce(v_min_age, 18))) then
    raise exception 'TK_SIGNUP_AGE: You must be at least % to use TwentyKilo.', coalesce(v_min_age, 18);
  end if;
  return new;
end;
$$;

create or replace function public.after_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, date_of_birth)
  values (new.id, (new.raw_user_meta_data ->> 'date_of_birth')::date)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

-- The sign-up form asks this first, because Auth hides why an account was refused. Says only 'ok' or 'full'.
-- Keeps its name and argument so phones still running the previous version of the app keep working.
create or replace function public.check_invite(p_code text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select count(*) from auth.users) >= coalesce((select (value #>> '{}')::integer from public.app_config where key = 'max_accounts'), 5)
    then 'full' else 'ok' end
$$;
