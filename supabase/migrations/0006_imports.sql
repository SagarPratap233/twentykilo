-- v2 Step 5: importing workout history from other apps' exports.

create table public.imports (
  id uuid primary key, -- created on the phone
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_label text not null check (char_length(source_label) between 1 and 60),
  header_signature text not null check (char_length(header_signature) <= 64),
  mapping jsonb not null check (jsonb_typeof(mapping) = 'object' and pg_column_size(mapping) < 20000),
  program_id uuid, -- the program this import created, removed with it
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index imports_user_idx on public.imports (user_id, created_at desc);

-- A mapping the user confirmed: the next export with the same headers imports without an AI call
create table public.saved_mappings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  header_signature text not null check (char_length(header_signature) <= 64),
  source_label text not null check (char_length(source_label) between 1 and 60),
  mapping jsonb not null check (jsonb_typeof(mapping) = 'object' and pg_column_size(mapping) < 20000),
  updated_at timestamptz not null default now(),
  primary key (user_id, header_signature)
);

-- Imported workouts remember their import; removing the import removes exactly them
alter table public.workouts add column import_id uuid;
alter table public.workouts
  add constraint workouts_import_fk foreign key (import_id, user_id)
  references public.imports (id, user_id) on delete cascade;
create index workouts_import_idx on public.workouts (import_id) where import_id is not null;

alter table public.imports enable row level security;
alter table public.saved_mappings enable row level security;
create policy "owner only" on public.imports for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.saved_mappings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.imports, public.saved_mappings from anon;
grant select, insert, update, delete on public.imports, public.saved_mappings to authenticated;

-- Saves one batch of imported workouts in one transaction. Workout ids are a hash of the workout,
-- so a workout that is already there (same file again, or a retried batch) is skipped.
-- Returns how many workouts were new.
create or replace function public.import_workouts(p_import jsonb, p_workouts jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_import uuid := (p_import->>'id')::uuid;
  v_new integer := 0;
  w jsonb;
begin
  if jsonb_array_length(p_workouts) > 100 then
    raise exception 'too many workouts in one batch';
  end if;

  insert into public.imports (id, source_label, header_signature, mapping)
  values (v_import, p_import->>'source_label', p_import->>'header_signature', p_import->'mapping')
  on conflict (id) do nothing;

  for w in select * from jsonb_array_elements(p_workouts) loop
    if jsonb_array_length(w->'sets') > 200 then
      raise exception 'too many sets';
    end if;
    insert into public.workouts (id, workout_name, performed_at, import_id)
    values ((w->>'id')::uuid, left(w->>'name', 60), (w->>'performed_at')::timestamptz, v_import)
    on conflict (id) do nothing;
    if found then
      v_new := v_new + 1;
      insert into public.workout_sets (workout_id, exercise_key, position, kind, weight_g, target, done)
      select (w->>'id')::uuid, e.value->>'exercise_key', (e.ord - 1)::integer, 'work',
             (e.value->>'weight_g')::integer, (e.value->>'reps')::integer, (e.value->>'reps')::integer
      from jsonb_array_elements(w->'sets') with ordinality as e(value, ord);
    end if;
  end loop;
  return v_new;
end;
$$;
grant execute on function public.import_workouts(jsonb, jsonb) to authenticated;

-- "Remove this import": its workouts (by cascade), the program it created and that program's progress.
-- Everything from before the import is untouched.
create or replace function public.remove_import(p_import_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_program uuid;
begin
  select program_id into v_program from public.imports where id = p_import_id;
  if not found then
    return;
  end if;
  if v_program is not null then
    delete from public.slot_state
     where slot_id in (
       select (slot->>'id')::uuid
         from public.programs p,
              jsonb_array_elements(p.definition->'workouts') as wk,
              jsonb_array_elements(wk->'slots') as slot
        where p.id = v_program);
    delete from public.programs where id = v_program;
  end if;
  delete from public.imports where id = p_import_id;
end;
$$;
grant execute on function public.remove_import(uuid) to authenticated;
