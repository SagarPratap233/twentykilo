-- A program is stored as ONE JSON document: it is always read and written as a whole.

create table public.programs (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and pg_column_size(definition) < 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index programs_user_idx on public.programs (user_id);

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  active_program_id uuid,
  next_workout_index integer not null default 0 check (next_workout_index between 0 and 1000),
  -- You can only point at YOUR OWN program; deleting it just clears the pointer
  foreign key (active_program_id, user_id) references public.programs (id, user_id)
    on delete set null (active_program_id)
);

-- Progress is tracked per exercise SLOT, so "squat 5×5" and "squat 3×8" in different workouts progress separately
create table public.slot_state (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slot_id uuid not null,
  working_weight_g integer not null check (working_weight_g between 0 and 500000),
  fail_streak integer not null default 0 check (fail_streak between 0 and 9),
  updated_at timestamptz not null default now(),
  primary key (user_id, slot_id)
);

-- Workouts can now come from any program; history never depends on the program still existing
alter table public.workouts
  alter column workout_type drop not null,
  drop constraint workouts_workout_type_check,
  add column program_id uuid,
  add column workout_name text check (char_length(workout_name) <= 60),
  add column notes text check (char_length(notes) <= 1000),
  add column duration_s integer check (duration_s between 0 and 86400);

-- One row per set: different weights per set (pyramids, back-offs) need this
create table public.workout_sets (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null,
  user_id uuid not null default auth.uid(),
  slot_id uuid,
  exercise_key text not null check (exercise_key ~ '^[a-z0-9_]{1,40}$'),
  position integer not null check (position between 0 and 200),
  kind text not null check (kind in ('work', 'top', 'backoff', 'amrap', 'timed')),
  weight_g integer not null check (weight_g between 0 and 500000),
  target integer not null check (target between 0 and 600),
  done integer check (done between 0 and 600), -- null = not logged
  unique (workout_id, position),
  foreign key (workout_id, user_id) references public.workouts (id, user_id) on delete cascade
);
create index workout_sets_workout_idx on public.workout_sets (workout_id);
create index workout_sets_user_exercise_idx on public.workout_sets (user_id, exercise_key);

-- Move v0 history into the new per-set table
insert into public.workout_sets (workout_id, user_id, exercise_key, position, kind, weight_g, target, done)
select we.workout_id, we.user_id, we.exercise_key,
       (row_number() over (partition by we.workout_id order by we.exercise_key, r.ord) - 1)::integer,
       'work', we.weight_g, 5, r.reps
from public.workout_exercises we
cross join lateral unnest(we.reps) with ordinality as r(reps, ord);

update public.workouts set workout_name = 'Workout ' || workout_type
where workout_name is null and workout_type is not null;

-- Row Level Security: owner only, nothing for anonymous users
alter table public.programs enable row level security;
alter table public.user_settings enable row level security;
alter table public.slot_state enable row level security;
alter table public.workout_sets enable row level security;

create policy "owner only" on public.programs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.user_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.slot_state for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.workout_sets for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.programs, public.user_settings, public.slot_state, public.workout_sets from anon;
grant select, insert, update, delete
  on public.programs, public.user_settings, public.slot_state, public.workout_sets to authenticated;

-- Saves a whole session in ONE transaction. A repeated workout id is a retry: do nothing,
-- so progression is never applied twice.
create or replace function public.save_session(
  p_workout jsonb,      -- {"id","program_id","workout_name","notes","duration_s"}
  p_sets jsonb,         -- [{"slot_id","exercise_key","position","kind","weight_g","target","done"}]
  p_states jsonb,       -- [{"slot_id","working_weight_g","fail_streak"}]
  p_next_index integer  -- next rotation position; null for weekday programs
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if jsonb_array_length(p_sets) > 200 then
    raise exception 'too many sets';
  end if;

  insert into public.workouts (id, program_id, workout_name, notes, duration_s)
  values ((p_workout->>'id')::uuid, (p_workout->>'program_id')::uuid, p_workout->>'workout_name',
          nullif(p_workout->>'notes', ''), (p_workout->>'duration_s')::integer)
  on conflict (id) do nothing;

  if not found then
    return false;
  end if;

  insert into public.workout_sets (workout_id, slot_id, exercise_key, position, kind, weight_g, target, done)
  select (p_workout->>'id')::uuid, s.slot_id, s.exercise_key, s.position, s.kind, s.weight_g, s.target, s.done
  from jsonb_to_recordset(p_sets) as s(slot_id uuid, exercise_key text, position integer, kind text,
                                       weight_g integer, target integer, done integer);

  insert into public.slot_state (slot_id, working_weight_g, fail_streak, updated_at)
  select s.slot_id, s.working_weight_g, s.fail_streak, now()
  from jsonb_to_recordset(p_states) as s(slot_id uuid, working_weight_g integer, fail_streak integer)
  on conflict (user_id, slot_id) do update
    set working_weight_g = excluded.working_weight_g,
        fail_streak = excluded.fail_streak,
        updated_at = excluded.updated_at;

  if p_next_index is not null then
    insert into public.user_settings (next_workout_index) values (p_next_index)
    on conflict (user_id) do update set next_workout_index = excluded.next_workout_index;
  end if;

  return true;
end;
$$;