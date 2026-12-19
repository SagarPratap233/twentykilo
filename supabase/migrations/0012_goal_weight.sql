-- v2 Step 12: an optional goal weight, for projected dates. Everything else in this step is calculated from existing rows.
alter table public.profiles add column goal_weight_g integer check (goal_weight_g between 30000 and 300000);
