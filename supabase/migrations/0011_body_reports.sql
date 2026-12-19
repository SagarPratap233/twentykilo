-- v2 Step 11: body-composition (BCA) reports. One per day; saving again the same day replaces it.
-- A bare body-fat reading is allowed: most other fields depend on the machine.

create table public.body_reports (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  report_date date not null,
  device text check (char_length(device) <= 80),
  weight_g integer check (weight_g between 20000 and 400000),
  smm_g integer check (smm_g between 5000 and 150000),          -- skeletal muscle mass
  fat_mass_g integer check (fat_mass_g between 500 and 300000),
  body_fat_pct numeric(4, 1) not null check (body_fat_pct between 2 and 75),
  visceral_level numeric(4, 1) check (visceral_level between 0 and 60),
  bmr_kcal integer check (bmr_kcal between 500 and 5000),
  tbw_g integer check (tbw_g between 10000 and 200000),         -- total body water
  segmental jsonb not null default '{}' check (jsonb_typeof(segmental) = 'object' and pg_column_size(segmental) < 4000),
  extras jsonb not null default '{}' check (jsonb_typeof(extras) = 'object' and pg_column_size(extras) < 8000),
  source text not null check (source in ('ai', 'manual', 'file')),
  created_at timestamptz not null default now(),
  primary key (user_id, report_date)
);

alter table public.body_reports enable row level security;
create policy "owner only" on public.body_reports for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.body_reports from anon;
grant select, insert, update, delete on public.body_reports to authenticated;
