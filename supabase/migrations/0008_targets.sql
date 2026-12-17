-- v2 Step 7: calorie and macro targets. Versioned: a new target starts on a date, and past days keep
-- the target that applied then. inputs records everything the calculation used, for the formula sheet.

create table public.targets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  effective_from date not null,
  kcal integer not null check (kcal between 800 and 6000),
  protein_g integer not null check (protein_g between 0 and 500),
  fat_g integer not null check (fat_g between 0 and 400),
  carbs_g integer not null check (carbs_g between 0 and 1000),
  method text not null check (method in ('calculated', 'manual')),
  inputs jsonb not null default '{}' check (jsonb_typeof(inputs) = 'object' and pg_column_size(inputs) < 10000),
  below_floor_confirmed boolean not null default false, -- a manual target under the safe minimum, accepted after the warning
  created_at timestamptz not null default now(),
  primary key (user_id, effective_from)
);

alter table public.targets enable row level security;
create policy "owner only" on public.targets for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.targets from anon;
grant select, insert, update, delete on public.targets to authenticated;
