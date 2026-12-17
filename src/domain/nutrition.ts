// Every food number in the app comes from here: grams × the database's per-100 g values.
// The AI only ever names foods and portions; it never supplies calories.

export type Per100 = { kcal: number; proteinG: number; carbsG: number; fatG: number; fibreG: number }
export type Food = Per100 & { id: number; name: string; synonyms: string[]; source: string }
export type Nutrients = Per100 // the same five numbers, for an amount rather than per 100 g

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack']
export const MEAL_LABELS: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' }

// One line of a logged meal. Stored as-is, so history never changes when the database does.
export type EntryItem = {
  foodId: number | null // null for a printed label or a recipe
  recipeId?: string | null
  name: string
  grams: number
  quantity: number
  unit: string // "g", "katori", "roti", "serving" …
  nutrients: Nutrients
  source: string // where the numbers came from: database name, "Label", "Recipe"
  assumptions: string[] // e.g. "1 katori = 150 g"
}

export const ZERO: Nutrients = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: 0 }

const round1 = (n: number) => Math.round(n * 10) / 10

export function nutrientsFor(per100: Per100, grams: number): Nutrients {
  const f = grams / 100
  return {
    kcal: Math.round(per100.kcal * f),
    proteinG: round1(per100.proteinG * f),
    carbsG: round1(per100.carbsG * f),
    fatG: round1(per100.fatG * f),
    fibreG: round1(per100.fibreG * f),
  }
}

export function sum(list: Nutrients[]): Nutrients {
  const t = list.reduce(
    (a, n) => ({ kcal: a.kcal + n.kcal, proteinG: a.proteinG + n.proteinG, carbsG: a.carbsG + n.carbsG, fatG: a.fatG + n.fatG, fibreG: a.fibreG + n.fibreG }),
    ZERO,
  )
  return { kcal: Math.round(t.kcal), proteinG: round1(t.proteinG), carbsG: round1(t.carbsG), fatG: round1(t.fatG), fibreG: round1(t.fibreG) }
}

// ---- Household measures ----

export type Measure = { foodId: number | null; unit: string; grams: number; mine: boolean }

// Grams for "2 katori of dal": the user's own measure first, then one for this food, then the general default
export function gramsFor(
  quantity: number, unit: string, foodId: number | null, measures: Measure[],
): { grams: number; why: string } | null {
  const u = unit.trim().toLowerCase()
  if (u === 'g' || u === 'gram' || u === 'grams' || u === 'ml') return { grams: quantity, why: `${quantity} ${u === 'ml' ? 'ml ≈ g' : 'g'}` }
  const candidates = measures.filter((m) => m.unit === u && (m.foodId === foodId || m.foodId === null))
  const rank = (m: Measure) => (m.mine ? 0 : 2) + (m.foodId === foodId ? 0 : 1)
  const best = candidates.sort((a, b) => rank(a) - rank(b))[0]
  if (!best) return null
  return {
    grams: Math.round(quantity * best.grams),
    why: `1 ${u} = ${Math.round(best.grams)} g${best.mine ? ' (yours)' : ''}`,
  }
}

// ---- Recipes ----

export type RecipeIngredient = { food: Per100; grams: number }

// Whole pot → one portion. By serving needs the number of servings; by grams needs the cooked weight
// (cooking changes the weight through water, not the nutrients). Null when the recipe can't answer.
export type RecipeBasis = { servings: number | null; cookedWeightG: number | null }

export function recipePortion(ingredients: RecipeIngredient[], basis: RecipeBasis, portion: { servings: number } | { grams: number }): Nutrients | null {
  const pot = sum(ingredients.map((i) => nutrientsFor(i.food, i.grams)))
  const fraction =
    'servings' in portion
      ? basis.servings && basis.servings > 0 ? portion.servings / basis.servings : null
      : basis.cookedWeightG && basis.cookedWeightG > 0 ? portion.grams / basis.cookedWeightG : null
  if (fraction === null) return null
  return {
    kcal: Math.round(pot.kcal * fraction), proteinG: round1(pot.proteinG * fraction), carbsG: round1(pot.carbsG * fraction),
    fatG: round1(pot.fatG * fraction), fibreG: round1(pot.fibreG * fraction),
  }
}

// Per 100 g of the cooked dish, so a recipe can be logged like any food (needs the cooked weight)
export function recipePer100(ingredients: RecipeIngredient[], cookedWeightG: number): Per100 {
  const pot = sum(ingredients.map((i) => nutrientsFor(i.food, i.grams)))
  const f = 100 / cookedWeightG
  return { kcal: Math.round(pot.kcal * f), proteinG: round1(pot.proteinG * f), carbsG: round1(pot.carbsG * f), fatG: round1(pot.fatG * f), fibreG: round1(pot.fibreG * f) }
}

// ---- Which day an entry counts for ----

// A 1 AM snack belongs to the day before when the day starts at 3 AM
export function dayFor(eatenAt: Date, dayStartHour: number): string {
  const shifted = new Date(eatenAt.getTime() - dayStartHour * 3_600_000)
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}-${String(shifted.getDate()).padStart(2, '0')}`
}

// Default meal for the time of day
export function mealAt(d: Date): Meal {
  const h = d.getHours()
  if (h >= 4 && h < 11) return 'breakfast'
  if (h >= 11 && h < 16) return 'lunch'
  if (h >= 18 && h < 23) return 'dinner'
  return 'snack'
}

// ---- Progress against the target ----

export type Status = 'under' | 'on' | 'over'

// Within 5% either way counts as on target
export function status(eaten: number, target: number): Status {
  if (target <= 0) return 'on'
  const ratio = eaten / target
  return ratio < 0.95 ? 'under' : ratio > 1.05 ? 'over' : 'on'
}

// ---- Foods that need a weight check ----

// Protein-dense foods where a guessed portion moves the protein total a lot: always ask for grams
const PROTEIN_HEAVY = /paneer|chicken|fish|egg|whey|curd|dahi|yog(h)?urt|soya|soy chunk|tofu|mutton|prawn|meat|protein/i

export function needsGramCheck(name: string): boolean {
  return PROTEIN_HEAVY.test(name)
}

// ---- Search ranking (the database search returns candidates; this orders them) ----

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

export function matchScore(query: string, food: Pick<Food, 'name' | 'synonyms'>): number {
  const q = clean(query)
  if (!q) return 0
  let best = 0
  for (const name of [food.name, ...food.synonyms]) {
    const n = clean(name)
    let s = 0
    if (n === q) s = 1
    else if (n.startsWith(q) || q.startsWith(n)) s = 0.85
    else if (n.split(' ').some((w) => w === q) || q.split(' ').every((w) => n.includes(w))) s = 0.7
    else if (n.includes(q)) s = 0.5
    else {
      const words = q.split(' ')
      s = (words.filter((w) => w.length > 2 && n.includes(w)).length / words.length) * 0.5
    }
    // Shorter names are more generic ("dal" beats "dal makhani with cream")
    s -= Math.min(0.1, Math.max(0, n.length - q.length) / 400)
    best = Math.max(best, s)
  }
  return best
}

export function rankFoods<T extends Pick<Food, 'name' | 'synonyms'>>(query: string, foods: T[]): T[] {
  return [...foods].map((f) => ({ f, s: matchScore(query, f) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.f)
}

// Pick automatically only when one candidate is clearly the same food
export function confidentMatch<T extends Pick<Food, 'name' | 'synonyms'>>(query: string, foods: T[]): T | null {
  const ranked = foods.map((f) => ({ f, s: matchScore(query, f) })).sort((a, b) => b.s - a.s)
  const [first, second] = ranked
  if (first && first.s >= 0.95 && (!second || second.s < first.s - 0.1)) return first.f
  return null
}
