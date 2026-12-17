import { supabase } from './supabase'
import { sum, type EntryItem, type Food, type Meal, type Measure, type Nutrients, type RecipeBasis } from '../domain/nutrition'

type FoodDb = { id: number; name: string; synonyms: string[]; source: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number; fibre_g: number }

const toFood = (r: FoodDb): Food => ({
  id: r.id, name: r.name, synonyms: r.synonyms ?? [], source: r.source,
  kcal: Number(r.kcal), proteinG: Number(r.protein_g), carbsG: Number(r.carbs_g), fatG: Number(r.fat_g), fibreG: Number(r.fibre_g),
})

export async function searchFoods(query: string, limit = 25): Promise<Food[]> {
  if (query.trim().length < 2) return []
  const { data, error } = await supabase.rpc('search_foods', { p_query: query.trim(), p_limit: limit })
  if (error) throw error
  return ((data ?? []) as FoodDb[]).map(toFood)
}

export async function loadFoodsById(ids: number[]): Promise<Food[]> {
  if (ids.length === 0) return []
  const { data, error } = await supabase.from('foods').select('*').in('id', ids)
  if (error) throw error
  return ((data ?? []) as FoodDb[]).map(toFood)
}

export async function loadMeasures(): Promise<Measure[]> {
  const { data, error } = await supabase.from('household_measures').select('user_id, food_id, unit, grams')
  if (error) throw error
  return ((data ?? []) as { user_id: string | null; food_id: number | null; unit: string; grams: number }[]).map((r) => ({
    foodId: r.food_id, unit: r.unit, grams: Number(r.grams), mine: r.user_id !== null,
  }))
}

// "My katori = 180 g": a correction becomes the user's own measure, for this food or for everything
export async function saveMyMeasure(userId: string, unit: string, grams: number, foodId: number | null): Promise<void> {
  const { error } = await supabase
    .from('household_measures')
    .upsert({ user_id: userId, food_id: foodId, unit: unit.toLowerCase(), grams }, { onConflict: 'user_id,food_id,unit' })
  if (error) throw error
}

export async function loadDayStartHour(): Promise<number> {
  const { data, error } = await supabase.from('user_settings').select('day_start_hour').maybeSingle()
  if (error) return 3
  return (data as { day_start_hour: number } | null)?.day_start_hour ?? 3
}

export async function saveDayStartHour(userId: string, hour: number): Promise<void> {
  const { error } = await supabase.from('user_settings').upsert({ user_id: userId, day_start_hour: hour })
  if (error) throw error
}

// ---- Entries ----

export type FoodEntry = {
  id: string
  eatenAt: string
  day: string
  meal: Meal
  items: EntryItem[]
  totals: Nutrients
  source: 'manual' | 'ai_text' | 'ai_photo' | 'label' | 'recipe' | 'repeat'
  pending?: boolean // still in the offline queue
}

type EntryDb = { id: string; eaten_at: string; day: string; meal: Meal; items: EntryItem[]; kcal: number; protein_g: number; carbs_g: number; fat_g: number; fibre_g: number; source: FoodEntry['source'] }

const fromDb = (r: EntryDb): FoodEntry => ({
  id: r.id, eatenAt: r.eaten_at, day: r.day, meal: r.meal, items: r.items, source: r.source,
  totals: { kcal: r.kcal, proteinG: Number(r.protein_g), carbsG: Number(r.carbs_g), fatG: Number(r.fat_g), fibreG: Number(r.fibre_g) },
})

export async function loadEntries(fromDay: string, toDay: string): Promise<FoodEntry[]> {
  const { data, error } = await supabase
    .from('food_entries')
    .select('id, eaten_at, day, meal, items, kcal, protein_g, carbs_g, fat_g, fibre_g, source')
    .gte('day', fromDay)
    .lte('day', toDay)
    .order('eaten_at', { ascending: true })
  if (error) throw error
  const saved = ((data ?? []) as EntryDb[]).map(fromDb)
  const queued = readQueue().filter((e) => e.day >= fromDay && e.day <= toDay && !saved.some((s) => s.id === e.id))
  return [...saved, ...queued.map((e) => ({ ...e, pending: true }))]
}

async function insertEntry(e: FoodEntry): Promise<void> {
  const t = sum(e.items.map((i) => i.nutrients))
  const { error } = await supabase.from('food_entries').upsert(
    {
      id: e.id, eaten_at: e.eatenAt, day: e.day, meal: e.meal, items: e.items,
      kcal: t.kcal, protein_g: t.proteinG, carbs_g: t.carbsG, fat_g: t.fatG, fibre_g: t.fibreG, source: e.source,
    },
    { onConflict: 'id', ignoreDuplicates: true }, // the same entry synced twice is stored once
  )
  if (error) throw error
}

const isOffline = (err: unknown) =>
  (typeof navigator !== 'undefined' && navigator.onLine === false) ||
  /failed to fetch|networkerror|load failed|network request failed/i.test(String((err as { message?: string })?.message ?? err))

// Saves now, or queues on the phone when offline; either way the entry shows straight away
export async function saveEntry(e: FoodEntry): Promise<'saved' | 'queued'> {
  try {
    await insertEntry(e)
    return 'saved'
  } catch (err) {
    if (!isOffline(err)) throw err
    writeQueue([...readQueue().filter((q) => q.id !== e.id), e])
    return 'queued'
  }
}

export async function deleteEntry(id: string): Promise<void> {
  writeQueue(readQueue().filter((q) => q.id !== id))
  const { error } = await supabase.from('food_entries').delete().eq('id', id)
  if (error) throw error
}

// ---- Offline queue (like the workout draft) ----

const QUEUE_KEY = 'twentykilo:food-queue:v1'

function readQueue(): FoodEntry[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY)
    const list = raw ? (JSON.parse(raw) as FoodEntry[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
function writeQueue(list: FoodEntry[]): void {
  try {
    if (list.length === 0) localStorage.removeItem(QUEUE_KEY)
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(list))
  } catch {
    // storage blocked: entries just won't survive closing the app while offline
  }
}

export function queuedCount(): number {
  return readQueue().length
}

// Sends queued entries; each has its own id, so a retry can't double-count
export async function flushQueue(): Promise<number> {
  let sent = 0
  for (const e of readQueue()) {
    try {
      await insertEntry(e)
      writeQueue(readQueue().filter((q) => q.id !== e.id))
      sent++
    } catch (err) {
      if (isOffline(err)) break
    }
  }
  return sent
}

// ---- Meal text typed while offline, read by AI once back online ----

const TEXT_QUEUE_KEY = 'twentykilo:meal-text-queue:v1'
export type QueuedText = { id: string; text: string; meal: Meal; eatenAt: string }

export function readTextQueue(): QueuedText[] {
  try {
    const list = JSON.parse(localStorage.getItem(TEXT_QUEUE_KEY) ?? '[]') as QueuedText[]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}
export function writeTextQueue(list: QueuedText[]): void {
  try {
    if (list.length === 0) localStorage.removeItem(TEXT_QUEUE_KEY)
    else localStorage.setItem(TEXT_QUEUE_KEY, JSON.stringify(list))
  } catch {
    // nothing to do
  }
}

// ---- Favourites, recent, saved meals ----

export async function loadFavourites(): Promise<number[]> {
  const { data, error } = await supabase.from('food_favourites').select('food_id')
  if (error) throw error
  return ((data ?? []) as { food_id: number }[]).map((r) => r.food_id)
}

export async function setFavourite(userId: string, foodId: number, on: boolean): Promise<void> {
  const { error } = on
    ? await supabase.from('food_favourites').upsert({ user_id: userId, food_id: foodId })
    : await supabase.from('food_favourites').delete().eq('food_id', foodId)
  if (error) throw error
}

// Foods from the last 14 days of entries, most recent first
export async function loadRecentFoodIds(sinceDay: string): Promise<number[]> {
  const { data, error } = await supabase.from('food_entries').select('items, eaten_at').gte('day', sinceDay).order('eaten_at', { ascending: false }).limit(60)
  if (error) throw error
  const ids: number[] = []
  for (const row of (data ?? []) as { items: EntryItem[] }[]) for (const i of row.items) if (i.foodId !== null && !ids.includes(i.foodId)) ids.push(i.foodId)
  return ids.slice(0, 20)
}

export type SavedMeal = { id: string; name: string; items: EntryItem[] }

export async function loadSavedMeals(): Promise<SavedMeal[]> {
  const { data, error } = await supabase.from('saved_meals').select('id, name, items').order('name')
  if (error) throw error
  return (data ?? []) as SavedMeal[]
}

export async function saveMeal(userId: string, name: string, items: EntryItem[]): Promise<void> {
  const { error } = await supabase.from('saved_meals').insert({ id: crypto.randomUUID(), user_id: userId, name: name.slice(0, 60), items })
  if (error) throw error
}

export async function deleteSavedMeal(id: string): Promise<void> {
  const { error } = await supabase.from('saved_meals').delete().eq('id', id)
  if (error) throw error
}

// ---- Recipes ----

export type Recipe = RecipeBasis & { id: string; name: string; items: { food: Food; grams: number }[] }

export async function loadRecipes(): Promise<Recipe[]> {
  const { data, error } = await supabase
    .from('recipes')
    .select('id, name, servings, cooked_weight_g, recipe_items(grams, foods(*))')
    .order('name')
  if (error) throw error
  return ((data ?? []) as unknown as { id: string; name: string; servings: number | null; cooked_weight_g: number | null; recipe_items: { grams: number; foods: FoodDb }[] }[]).map((r) => ({
    id: r.id,
    name: r.name,
    servings: r.servings === null ? null : Number(r.servings),
    cookedWeightG: r.cooked_weight_g,
    items: r.recipe_items.map((i) => ({ food: toFood(i.foods), grams: Number(i.grams) })),
  }))
}

export async function saveRecipe(userId: string, r: Recipe): Promise<void> {
  const { error } = await supabase.from('recipes').upsert({ id: r.id, user_id: userId, name: r.name.slice(0, 80), servings: r.servings, cooked_weight_g: r.cookedWeightG })
  if (error) throw error
  const { error: delError } = await supabase.from('recipe_items').delete().eq('recipe_id', r.id)
  if (delError) throw delError
  const { error: insError } = await supabase
    .from('recipe_items')
    .insert(r.items.map((i) => ({ recipe_id: r.id, user_id: userId, food_id: i.food.id, grams: i.grams })))
  if (insError) throw insError
}

export async function deleteRecipe(id: string): Promise<void> {
  const { error } = await supabase.from('recipes').delete().eq('id', id)
  if (error) throw error
}
