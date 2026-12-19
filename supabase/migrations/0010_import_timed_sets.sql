-- Import fix: timed sets (planks) keep their kind instead of being saved as reps.
-- Replaces import_workouts from 0006; everything else in it is unchanged.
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
      select (w->>'id')::uuid, e.value->>'exercise_key', (e.ord - 1)::integer, coalesce(e.value->>'kind', 'work'),
             (e.value->>'weight_g')::integer, (e.value->>'reps')::integer, (e.value->>'reps')::integer
      from jsonb_array_elements(w->'sets') with ordinality as e(value, ord);
    end if;
  end loop;
  return v_new;
end;
$$;
grant execute on function public.import_workouts(jsonb, jsonb) to authenticated;
