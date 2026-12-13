-- TwentyKilo v0 schema
-- Rules: weights in integer grams; RLS on every table; owner-only access; nothing for anonymous users.

create table public.exercise_state (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_key text not null check (exercise_key in ('squat', 'bench', 'row', 'ohp', 'deadlift')),
  working_weight_g integer not null check (working_weight_g between 0 and 500000),
  fail_streak integer not null default 0 check (fail_streak between 0 and 9),
  updated_at timestamptz not null default now(),
  primary key (user_id, exercise_key)
);

create table public.workouts (
  id uuid primary key, -- generated on the phone, so a retried save can't create a duplicate
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_type text not null check (workout_type in ('A', 'B')),
  performed_at timestamptz not null default now(),
  unique (id, user_id) -- lets workout_exercises prove it belongs to the same owner
);
create index workouts_user_performed_idx on public.workouts (user_id, performed_at desc);

create table public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null,
  user_id uuid not null default auth.uid(),
  exercise_key text not null check (exercise_key in ('squat', 'bench', 'row', 'ohp', 'deadlift')),
  weight_g integer not null check (weight_g between 0 and 500000),
  reps integer[] not null check (
    cardinality(reps) between 1 and 10
    and array_position(reps, null) is null
    and 0 <= all (reps) and 100 >= all (reps)
  ),
  unique (workout_id, exercise_key),
  -- Composite key: you can only attach exercises to YOUR OWN workout
  foreign key (workout_id, user_id) references public.workouts (id, user_id) on delete cascade
);
create index workout_exercises_workout_idx on public.workout_exercises (workout_id);

-- Row Level Security: each user sees and changes only their own rows
alter table public.exercise_state enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;

create policy "owner only" on public.exercise_state
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.workouts
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.workout_exercises
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Defence in depth: anonymous users get no table access at all
revoke all on public.exercise_state, public.workouts, public.workout_exercises from anon;
grant select, insert, update, delete
  on public.exercise_state, public.workouts, public.workout_exercises to authenticated;

-- Saves a whole workout in ONE transaction: all of it is saved, or none of it.
-- A repeated workout id means a retry, so it does nothing and progression is never applied twice.
create or replace function public.save_workout(
  p_workout_id uuid,
  p_workout_type text,
  p_exercises jsonb, -- [{"exercise_key":"squat","weight_g":60000,"reps":[5,5,5,5,5]}]
  p_states jsonb     -- [{"exercise_key":"squat","working_weight_g":62500,"fail_streak":0}]
) returns boolean
language plpgsql
security invoker -- runs as the caller, so RLS still applies inside
set search_path = ''
as $$
begin
  insert into public.workouts (id, workout_type)
  values (p_workout_id, p_workout_type)
  on conflict (id) do nothing;

  if not found then
    return false; -- already saved earlier: safe no-op
  end if;

  insert into public.workout_exercises (workout_id, exercise_key, weight_g, reps)
  select p_workout_id, e.exercise_key, e.weight_g, e.reps
  from jsonb_to_recordset(p_exercises) as e(exercise_key text, weight_g integer, reps integer[]);

  insert into public.exercise_state (exercise_key, working_weight_g, fail_streak, updated_at)
  select s.exercise_key, s.working_weight_g, s.fail_streak, now()
  from jsonb_to_recordset(p_states) as s(exercise_key text, working_weight_g integer, fail_streak integer)
  on conflict (user_id, exercise_key) do update
    set working_weight_g = excluded.working_weight_g,
        fail_streak = excluded.fail_streak,
        updated_at = excluded.updated_at;

  return true;
end;
$$;
