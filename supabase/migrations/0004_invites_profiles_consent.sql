-- v2 Step 3: invite-only sign-up, age gate, profiles and consent records.
-- The rules live here (in triggers), so they hold even if someone calls the Auth API directly.

-- Settings only the app owner changes (dashboard / SQL editor). No user can read or write them.
create table public.app_config (
  key text primary key,
  value jsonb not null
);
alter table public.app_config enable row level security; -- no policies: users get nothing
revoke all on public.app_config from anon, authenticated;
insert into public.app_config (key, value) values ('max_accounts', '5'), ('min_age_years', '18');

-- Invite codes, created by the owner. A code is spent once used_at is set (used_by clears if that account is deleted).
create table public.invites (
  code text primary key check (code ~ '^[A-Z0-9-]{6,32}$'),
  note text,
  created_at timestamptz not null default now(),
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);
alter table public.invites enable row level security; -- no policies: only the owner (service role) manages them
revoke all on public.invites from anon, authenticated;

-- Lets the sign-up form explain a bad code before trying. Says nothing about who used it.
create or replace function public.check_invite(p_code text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_used timestamptz;
  v_max integer;
begin
  select (value #>> '{}')::integer into v_max from public.app_config where key = 'max_accounts';
  if (select count(*) from auth.users) >= coalesce(v_max, 5) then
    return 'full';
  end if;
  select used_at into v_used from public.invites where code = upper(trim(p_code));
  if not found then
    return 'invalid';
  elsif v_used is not null then
    return 'used';
  end if;
  return 'ok';
end;
$$;
revoke all on function public.check_invite(text) from public;
grant execute on function public.check_invite(text) to anon, authenticated;

-- Runs before every new account. Refuses: no/used/unknown code, account limit reached, under the minimum age.
create or replace function public.enforce_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', '')));
  v_dob date;
  v_max integer;
  v_min_age integer;
begin
  -- One sign-up at a time, so two people can't both take the 5th place or the same code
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

  perform 1 from public.invites where code = v_code and used_at is null for update;
  if not found then
    raise exception 'TK_SIGNUP_INVITE: That invite code is not valid or has already been used.';
  end if;
  return new;
end;
$$;

create trigger enforce_signup
  before insert on auth.users
  for each row execute function public.enforce_signup();

-- Profile: what the calculations need (BMR, protein, projections). One row per person.
create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  sex text check (sex in ('male', 'female')),
  date_of_birth date check (date_of_birth > date '1900-01-01'),
  height_mm integer check (height_mm between 1000 and 2500),
  experience text check (experience in ('new', 'under_1y', '1_3y', '3y_plus')),
  goal text check (goal in ('cut', 'recomp', 'lean_bulk', 'maintain')),
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "owner only" on public.profiles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.profiles from anon;
grant select, insert, update, delete on public.profiles to authenticated;

-- After the account exists: spend the code and start the profile with the date of birth given at sign-up
create or replace function public.after_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.invites
     set used_by = new.id, used_at = now()
   where code = upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', ''))) and used_at is null;
  insert into public.profiles (user_id, date_of_birth)
  values (new.id, (new.raw_user_meta_data ->> 'date_of_birth')::date)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

create trigger after_signup
  after insert on auth.users
  for each row execute function public.after_signup();

-- Consent: an append-only record. Withdrawing adds a new row with granted = false; history is never edited.
create table public.consents (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('account', 'health', 'ai')),
  granted boolean not null,
  text_version text not null check (char_length(text_version) between 1 and 20),
  created_at timestamptz not null default now()
);
create index consents_user_kind_idx on public.consents (user_id, kind, created_at desc);
alter table public.consents enable row level security;
create policy "read own" on public.consents for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "add own" on public.consents for insert to authenticated
  with check ((select auth.uid()) = user_id);
revoke all on public.consents from anon;
grant select, insert on public.consents to authenticated;

-- Latest decision for one kind of consent, for the signed-in user. Used by Edge Functions and later policies.
create or replace function public.has_consent(p_kind text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select granted from public.consents
      where user_id = (select auth.uid()) and kind = p_kind
      order by created_at desc, id desc limit 1),
    false)
$$;
grant execute on function public.has_consent(text) to authenticated;

-- "Delete my account": removes the signed-in user. Every table that holds their data references
-- auth.users with ON DELETE CASCADE (or hangs off a table that does), so all of it goes in the same
-- transaction. Files in Storage are removed by the app first (Step 13 adds the first bucket).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
