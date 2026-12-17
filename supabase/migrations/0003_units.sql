-- v2 Step 2: kg or lb, synced across the user's devices.
-- Weights stay in whole grams; the unit only changes display and rounding.
alter table public.user_settings
  add column weight_unit text not null default 'kg' check (weight_unit in ('kg', 'lb')),
  add column height_unit text not null default 'cm' check (height_unit in ('cm', 'ftin'));
