-- v2 Step 6: body weight and tape measurements. One weigh-in and one set of measurements per day;
-- saving again the same day replaces the earlier entry.

create table public.body_weights (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  grams integer not null check (grams between 20000 and 400000),
  created_at timestamptz not null default now(),
  primary key (user_id, date)
);

create table public.measurements (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  waist_mm integer check (waist_mm between 300 and 2500),
  chest_mm integer check (chest_mm between 300 and 2500),
  hips_mm integer check (hips_mm between 300 and 2500),
  arm_mm integer check (arm_mm between 100 and 1000),
  thigh_mm integer check (thigh_mm between 200 and 1500),
  created_at timestamptz not null default now(),
  primary key (user_id, date),
  check (coalesce(waist_mm, chest_mm, hips_mm, arm_mm, thigh_mm) is not null)
);

alter table public.body_weights enable row level security;
alter table public.measurements enable row level security;
create policy "owner only" on public.body_weights for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.measurements for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.body_weights, public.measurements from anon;
grant select, insert, update, delete on public.body_weights, public.measurements to authenticated;
