-- v2 Step 8: food database, household measures, food log, recipes, saved meals.

-- Foods are shared and read-only to users; the seed script (scripts/seed-foods.mjs) loads the full databases.
create table public.foods (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 200),
  synonyms text[] not null default '{}',
  source text not null check (char_length(source) between 1 and 60),
  source_code text, -- id in the source database, so re-seeding updates instead of duplicating
  kcal numeric(6,1) not null check (kcal between 0 and 950),
  protein_g numeric(5,1) not null check (protein_g between 0 and 100),
  carbs_g numeric(5,1) not null check (carbs_g between 0 and 100),
  fat_g numeric(5,1) not null check (fat_g between 0 and 100),
  fibre_g numeric(5,1) not null default 0 check (fibre_g between 0 and 100),
  unique (source, name),
  unique (source, source_code) -- many rows may have no code (nulls are distinct)
);
alter table public.foods enable row level security;
create policy "everyone signed in can read" on public.foods for select to authenticated using (true);
revoke all on public.foods from anon;
grant select on public.foods to authenticated;

-- Search by name and synonyms; the app ranks the candidates
create or replace function public.search_foods(p_query text, p_limit integer default 25)
returns setof public.foods
language sql
stable
security invoker
set search_path = ''
as $$
  select f.* from public.foods f
   where p_query is not null and char_length(trim(p_query)) >= 2
     and (f.name ilike '%' || trim(p_query) || '%'
          or exists (select 1 from unnest(f.synonyms) s where s ilike '%' || trim(p_query) || '%'))
   order by (lower(f.name) = lower(trim(p_query)) or lower(trim(p_query)) = any (select lower(s) from unnest(f.synonyms) s)) desc,
            char_length(f.name)
   limit least(greatest(p_limit, 1), 50)
$$;
grant execute on function public.search_foods(text, integer) to authenticated;

-- Household measures: shared defaults (user_id null) and each user's own ("my katori = 180 g")
create table public.household_measures (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade, -- null = shared default
  food_id bigint references public.foods (id) on delete cascade, -- null = any food
  unit text not null check (unit ~ '^[a-z ]{1,20}$'),
  grams numeric(7,1) not null check (grams > 0 and grams <= 5000)
);
create unique index household_measures_unique_idx on public.household_measures (user_id, food_id, unit) nulls not distinct;
alter table public.household_measures enable row level security;
create policy "read shared and own" on public.household_measures for select to authenticated
  using (user_id is null or (select auth.uid()) = user_id);
create policy "write own" on public.household_measures for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "update own" on public.household_measures for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own" on public.household_measures for delete to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.household_measures from anon;
grant select, insert, update, delete on public.household_measures to authenticated;

-- The food log. id comes from the phone, so an entry saved offline and synced twice is stored once.
-- items keeps each line's grams, nutrients, source and assumptions exactly as logged.
create table public.food_entries (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  eaten_at timestamptz not null,
  day date not null, -- the day it counts toward (day_start_hour applied on the phone)
  meal text not null check (meal in ('breakfast', 'lunch', 'dinner', 'snack')),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40 and pg_column_size(items) < 40000),
  kcal integer not null check (kcal between 0 and 20000),
  protein_g numeric(6,1) not null check (protein_g between 0 and 2000),
  carbs_g numeric(6,1) not null check (carbs_g between 0 and 3000),
  fat_g numeric(6,1) not null check (fat_g between 0 and 2000),
  fibre_g numeric(6,1) not null default 0 check (fibre_g between 0 and 1000),
  source text not null check (source in ('manual', 'ai_text', 'ai_photo', 'label', 'recipe', 'repeat')),
  created_at timestamptz not null default now()
);
create index food_entries_user_day_idx on public.food_entries (user_id, day desc);

create table public.recipes (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  servings numeric(5,1) check (servings > 0 and servings <= 100),
  cooked_weight_g integer check (cooked_weight_g between 1 and 50000),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  check (servings is not null or cooked_weight_g is not null)
);

create table public.recipe_items (
  id bigint generated always as identity primary key,
  recipe_id uuid not null,
  user_id uuid not null default auth.uid(),
  food_id bigint not null references public.foods (id),
  grams numeric(7,1) not null check (grams > 0 and grams <= 20000),
  foreign key (recipe_id, user_id) references public.recipes (id, user_id) on delete cascade
);
create index recipe_items_recipe_idx on public.recipe_items (recipe_id);

-- A meal you eat often, logged again in one tap
create table public.saved_meals (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40 and pg_column_size(items) < 40000),
  created_at timestamptz not null default now()
);

create table public.food_favourites (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  food_id bigint not null references public.foods (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, food_id)
);

alter table public.food_entries enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.saved_meals enable row level security;
alter table public.food_favourites enable row level security;
create policy "owner only" on public.food_entries for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.recipes for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.recipe_items for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.saved_meals for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "owner only" on public.food_favourites for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.food_entries, public.recipes, public.recipe_items, public.saved_meals, public.food_favourites from anon;
grant select, insert, update, delete
  on public.food_entries, public.recipes, public.recipe_items, public.saved_meals, public.food_favourites to authenticated;

-- When the food day starts (a 1 AM snack counts toward the day before)
alter table public.user_settings
  add column day_start_hour integer not null default 3 check (day_start_hour between 0 and 6);

-- ---- Shared defaults ----

-- General household measures (grams of a typical cooked portion; per-food measures below override them)
insert into public.household_measures (user_id, food_id, unit, grams) values
  (null, null, 'katori', 150), (null, null, 'bowl', 250), (null, null, 'roti', 40), (null, null, 'ladle', 60),
  (null, null, 'scoop', 30), (null, null, 'glass', 250), (null, null, 'cup', 240), (null, null, 'tbsp', 15),
  (null, null, 'tsp', 5), (null, null, 'plate', 300), (null, null, 'slice', 28), (null, null, 'serving', 200);

-- A small starter list so logging works before the full databases are seeded. Values are approximate
-- per-100 g figures for common foods; the seed script adds INDB / IFCT foods alongside them.
insert into public.foods (name, synonyms, source, kcal, protein_g, carbs_g, fat_g, fibre_g) values
  ('Roti / chapati (whole wheat, no ghee)', '{roti,chapati,phulka,fulka}', 'TwentyKilo starter (approx.)', 300, 9.0, 50.0, 7.0, 5.0),
  ('Rice, white, cooked', '{rice,chawal,steamed rice,plain rice}', 'TwentyKilo starter (approx.)', 130, 2.7, 28.0, 0.3, 0.4),
  ('Dal, toor/arhar, cooked (plain)', '{dal,daal,toor dal,arhar dal,yellow dal}', 'TwentyKilo starter (approx.)', 116, 6.8, 15.0, 3.0, 3.0),
  ('Dal tadka', '{dal tadka,tadka dal,dal fry}', 'TwentyKilo starter (approx.)', 130, 6.5, 14.0, 5.5, 3.0),
  ('Rajma curry', '{rajma,kidney bean curry}', 'TwentyKilo starter (approx.)', 140, 6.0, 17.0, 5.0, 5.0),
  ('Chole (chickpea curry)', '{chole,chana masala,chhole}', 'TwentyKilo starter (approx.)', 160, 7.0, 20.0, 6.0, 6.0),
  ('Paneer', '{paneer,cottage cheese}', 'TwentyKilo starter (approx.)', 265, 18.3, 3.6, 20.8, 0),
  ('Paneer bhurji', '{paneer bhurji,scrambled paneer}', 'TwentyKilo starter (approx.)', 250, 14.0, 5.0, 19.0, 1.0),
  ('Egg, whole, boiled', '{egg,boiled egg,anda,eggs}', 'TwentyKilo starter (approx.)', 155, 12.6, 1.1, 10.6, 0),
  ('Egg omelette (with oil)', '{omelette,omelet}', 'TwentyKilo starter (approx.)', 190, 11.0, 2.0, 15.0, 0.3),
  ('Chicken breast, cooked', '{chicken breast,grilled chicken,chicken}', 'TwentyKilo starter (approx.)', 165, 31.0, 0, 3.6, 0),
  ('Chicken curry', '{chicken curry,chicken masala}', 'TwentyKilo starter (approx.)', 150, 15.0, 4.0, 8.0, 1.0),
  ('Fish curry', '{fish curry,machli}', 'TwentyKilo starter (approx.)', 130, 14.0, 4.0, 6.5, 0.5),
  ('Curd / dahi (whole milk)', '{curd,dahi,yogurt,yoghurt}', 'TwentyKilo starter (approx.)', 60, 3.1, 4.7, 3.3, 0),
  ('Milk, whole (3% fat)', '{milk,doodh}', 'TwentyKilo starter (approx.)', 61, 3.2, 4.8, 3.3, 0),
  ('Whey protein powder', '{whey,protein powder,protein shake}', 'TwentyKilo starter (approx.)', 400, 78.0, 8.0, 6.0, 0),
  ('Soya chunks, dry', '{soya chunks,soy chunks,nutrela,meal maker}', 'TwentyKilo starter (approx.)', 345, 52.0, 33.0, 0.5, 13.0),
  ('Idli', '{idli,idly}', 'TwentyKilo starter (approx.)', 146, 4.5, 30.0, 0.4, 1.5),
  ('Dosa, plain', '{dosa,dosai,plain dosa}', 'TwentyKilo starter (approx.)', 168, 3.9, 29.0, 3.7, 1.0),
  ('Sambar', '{sambar,sambhar}', 'TwentyKilo starter (approx.)', 65, 3.0, 9.0, 2.0, 2.5),
  ('Poha', '{poha,aval,chivda}', 'TwentyKilo starter (approx.)', 130, 2.5, 23.0, 3.2, 1.0),
  ('Upma', '{upma,uppittu}', 'TwentyKilo starter (approx.)', 140, 3.5, 21.0, 4.5, 1.5),
  ('Aloo sabzi (potato curry)', '{aloo sabzi,aloo,potato curry,aloo bhaji}', 'TwentyKilo starter (approx.)', 110, 2.0, 15.0, 5.0, 2.0),
  ('Mixed vegetable sabzi', '{sabzi,sabji,mix veg,vegetable curry}', 'TwentyKilo starter (approx.)', 90, 2.5, 9.0, 5.0, 3.0),
  ('Paratha, plain', '{paratha,parantha}', 'TwentyKilo starter (approx.)', 330, 7.5, 45.0, 13.0, 4.0),
  ('Bread, white', '{bread,white bread,slice bread}', 'TwentyKilo starter (approx.)', 265, 9.0, 49.0, 3.2, 2.7),
  ('Oats, dry', '{oats,oatmeal,rolled oats}', 'TwentyKilo starter (approx.)', 389, 16.9, 66.0, 6.9, 10.6),
  ('Banana', '{banana,kela}', 'TwentyKilo starter (approx.)', 89, 1.1, 23.0, 0.3, 2.6),
  ('Apple', '{apple,seb}', 'TwentyKilo starter (approx.)', 52, 0.3, 14.0, 0.2, 2.4),
  ('Peanuts, roasted', '{peanuts,moongfali,groundnuts}', 'TwentyKilo starter (approx.)', 585, 25.8, 21.5, 49.7, 8.0),
  ('Almonds', '{almonds,badam}', 'TwentyKilo starter (approx.)', 579, 21.2, 21.6, 49.9, 12.5),
  ('Ghee', '{ghee,clarified butter}', 'TwentyKilo starter (approx.)', 900, 0, 0, 100, 0),
  ('Cooking oil (any vegetable oil)', '{oil,cooking oil,refined oil,mustard oil,sunflower oil}', 'TwentyKilo starter (approx.)', 884, 0, 0, 100, 0),
  ('Sugar', '{sugar,cheeni}', 'TwentyKilo starter (approx.)', 387, 0, 100, 0, 0),
  ('Tea with milk and sugar', '{chai,tea,masala chai}', 'TwentyKilo starter (approx.)', 55, 1.5, 8.0, 1.6, 0),
  ('Toor dal, raw', '{toor dal raw,arhar dal raw}', 'TwentyKilo starter (approx.)', 343, 22.3, 57.6, 1.5, 15.0),
  ('Moong dal, raw', '{moong dal raw,mung dal raw}', 'TwentyKilo starter (approx.)', 348, 24.0, 59.0, 1.2, 8.0),
  ('Rice, white, raw', '{rice raw,uncooked rice}', 'TwentyKilo starter (approx.)', 345, 6.8, 78.0, 0.5, 1.3),
  ('Whole wheat flour (atta)', '{atta,wheat flour,whole wheat flour}', 'TwentyKilo starter (approx.)', 341, 12.1, 69.4, 1.7, 11.2),
  ('Onion', '{onion,pyaz}', 'TwentyKilo starter (approx.)', 40, 1.1, 9.3, 0.1, 1.7),
  ('Tomato', '{tomato,tamatar}', 'TwentyKilo starter (approx.)', 18, 0.9, 3.9, 0.2, 1.2),
  ('Potato, raw', '{potato raw,aloo raw}', 'TwentyKilo starter (approx.)', 77, 2.0, 17.0, 0.1, 2.2),
  ('Chickpeas (kabuli chana), dry', '{kabuli chana,chickpeas dry,chole dry}', 'TwentyKilo starter (approx.)', 364, 19.3, 61.0, 6.0, 17.0),
  ('Rajma (kidney beans), dry', '{rajma dry,kidney beans dry}', 'TwentyKilo starter (approx.)', 333, 23.6, 60.0, 0.8, 15.0);

-- Food-specific measures (a "piece" of egg is not a "piece" of dosa)
insert into public.household_measures (user_id, food_id, unit, grams)
select null, f.id, m.unit, m.grams
  from (values
    ('Roti / chapati (whole wheat, no ghee)', 'piece', 40), ('Roti / chapati (whole wheat, no ghee)', 'roti', 40),
    ('Paratha, plain', 'piece', 80), ('Egg, whole, boiled', 'piece', 50), ('Egg omelette (with oil)', 'piece', 70),
    ('Idli', 'piece', 40), ('Dosa, plain', 'piece', 90), ('Banana', 'piece', 118), ('Apple', 'piece', 180),
    ('Bread, white', 'slice', 28), ('Bread, white', 'piece', 28), ('Whey protein powder', 'scoop', 32),
    ('Tea with milk and sugar', 'cup', 150), ('Tea with milk and sugar', 'glass', 150),
    ('Rice, white, cooked', 'katori', 150), ('Rice, white, cooked', 'plate', 250), ('Ghee', 'tsp', 5), ('Ghee', 'tbsp', 14)
  ) as m(food_name, unit, grams)
  join public.foods f on f.name = m.food_name;
