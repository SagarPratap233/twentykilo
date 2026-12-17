// A meal being put together, by search or by AI, before "Save meal". Where the numbers come from, in order:
// 1. numbers the user typed, 2. a printed nutrition label, 3. the food database × grams,
// 4. the AI's own estimate, only when the food isn't in the database, and only after the user checks it.
import { gramsFor, needsGramCheck, nutrientsFor, type EntryItem, type Food, type Measure, type Nutrients, type Per100 } from './nutrition'

export type DraftItem = {
  key: string
  said: string // the name as typed or seen ("paneer bhurji")
  preparation: string | null
  food: Food | null // matched database food; null = the user must pick
  candidates: Food[]
  quantity: number
  unit: string
  gramsOverride: number | null // the user typed grams
  label: { name: string; per100: Per100 } | null // from a nutrition label: beats the database
  confidence: number | null // from the AI, 0–1
  gramsConfirmed: boolean // protein-heavy foods and AI estimates need this before saving
  estimate: { grams: number; nutrients: Nutrients } | null // the AI's guess, for foods not in the database
  nutrientsOverride: Nutrients | null // numbers the user typed: always win
}

export type Resolved = { grams: number; why: string; item: EntryItem } | { problem: string }

export function newDraftItem(said: string, quantity: number, unit: string, extra: Partial<DraftItem> = {}): DraftItem {
  return {
    key: extra.key ?? `${said}-${Math.random().toString(36).slice(2, 8)}`,
    said, preparation: null, food: null, candidates: [], quantity, unit, gramsOverride: null, label: null,
    confidence: null, gramsConfirmed: false, estimate: null, nutrientsOverride: null, ...extra,
  }
}

const BY_WEIGHT = ['g', 'gram', 'grams', 'ml']
const isByWeight = (unit: string) => BY_WEIGHT.includes(unit.trim().toLowerCase())
const scale = (n: Nutrients, f: number): Nutrients => ({
  kcal: Math.round(n.kcal * f), proteinG: Math.round(n.proteinG * f * 10) / 10, carbsG: Math.round(n.carbsG * f * 10) / 10,
  fatG: Math.round(n.fatG * f * 10) / 10, fibreG: Math.round(n.fibreG * f * 10) / 10,
})

// Grams for this item from what we know: typed grams, then the measure table, then the AI's estimate
function gramsOf(d: DraftItem, measures: Measure[]): { grams: number; why: string } | null {
  if (d.gramsOverride !== null) return { grams: d.gramsOverride, why: `${d.gramsOverride} g, entered by you` }
  const g = gramsFor(d.quantity, d.unit, d.food?.id ?? null, measures)
  if (g) return { grams: g.grams, why: isByWeight(d.unit) || d.quantity === 1 ? g.why : `${d.quantity} × ${g.why.replace(/^1 /, '')}` }
  if (d.estimate) return { grams: d.estimate.grams, why: `about ${d.estimate.grams} g (AI estimate)` }
  return null
}

export function resolveItem(d: DraftItem, measures: Measure[]): Resolved {
  const name = d.label?.name ?? d.food?.name ?? d.said
  const base = (grams: number, nutrients: Nutrients, source: string, assumptions: string[]): Resolved => ({
    grams,
    why: assumptions[0] ?? '',
    item: {
      foodId: d.label || d.nutrientsOverride ? null : (d.food?.id ?? null),
      name,
      grams,
      quantity: d.gramsOverride !== null ? grams : d.quantity,
      unit: d.gramsOverride !== null ? 'g' : d.unit,
      nutrients,
      source,
      assumptions,
    },
  })

  // 1. The user's own numbers
  if (d.nutrientsOverride) {
    const g = gramsOf(d, measures)
    return base(g?.grams ?? 0, d.nutrientsOverride, 'Entered by you', [g ? g.why : 'amount not weighed', 'numbers entered by you'])
  }

  const per100 = d.label?.per100 ?? d.food ?? null
  const g = gramsOf(d, measures)

  // 2–3. A label or a database food: grams × per-100 g values
  if (per100) {
    if (!g) return { problem: `How much is 1 ${d.unit}? Enter grams` }
    if (!(g.grams > 0 && g.grams <= 5000)) return { problem: 'Enter a weight between 1 and 5000 g' }
    const assumptions = [g.why]
    if (d.preparation) assumptions.push(`prepared: ${d.preparation}`)
    if (d.food && !d.label && d.food.name.toLowerCase() !== d.said.toLowerCase()) assumptions.push(`"${d.said}" matched to ${d.food.name}`)
    return base(g.grams, nutrientsFor(per100, g.grams), d.label ? 'Nutrition label' : d.food!.source, assumptions)
  }

  // 4. Not in the database: the AI's estimate, scaled if the user changed the amount
  if (d.estimate) {
    const grams = g?.grams ?? d.estimate.grams
    if (!(grams > 0 && grams <= 5000)) return { problem: 'Enter a weight between 1 and 5000 g' }
    const factor = d.estimate.grams > 0 ? grams / d.estimate.grams : 1
    return base(grams, scale(d.estimate.nutrients, factor), 'AI estimate', [g?.why ?? `about ${grams} g`, 'AI estimate: not in the food database'])
  }

  return { problem: 'Pick the matching food, or enter the numbers yourself' }
}

// Protein-heavy foods guessed by AI need the user to confirm the grams before saving
export function needsConfirmation(d: DraftItem): boolean {
  if (d.gramsConfirmed || d.nutrientsOverride) return false
  if (!d.food && !d.label && d.estimate) return true // an AI estimate is always checked by the user
  return d.confidence !== null && d.gramsOverride === null && needsGramCheck(d.label?.name ?? d.food?.name ?? d.said)
}

// What stops "Save meal"
export function blockers(items: DraftItem[], measures: Measure[]): string[] {
  const out: string[] = []
  for (const d of items) {
    const r = resolveItem(d, measures)
    if ('problem' in r) out.push(`${d.said}: ${r.problem}`)
    else if (needsConfirmation(d)) out.push(`${d.said}: ${!d.food && !d.label ? 'check the AI estimate' : 'confirm the grams'}`)
  }
  return out
}

// Label values per 100 g from what was printed (per 100 g if given, else per serving ÷ serving size)
export function labelPer100(label: {
  serving_size_g: number | null
  per_serving: Record<'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fibre_g', number | null>
  per_100g: Record<'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fibre_g', number | null>
}): Per100 | null {
  const p = label.per_100g
  if (p.kcal !== null && p.protein_g !== null) {
    return { kcal: p.kcal, proteinG: p.protein_g, carbsG: p.carbs_g ?? 0, fatG: p.fat_g ?? 0, fibreG: p.fibre_g ?? 0 }
  }
  const s = label.per_serving
  if (s.kcal !== null && s.protein_g !== null && label.serving_size_g && label.serving_size_g > 0) {
    const f = 100 / label.serving_size_g
    const r = (n: number | null) => Math.round((n ?? 0) * f * 10) / 10
    return { kcal: Math.round(s.kcal * f), proteinG: r(s.protein_g), carbsG: r(s.carbs_g), fatG: r(s.fat_g), fibreG: r(s.fibre_g) }
  }
  return null
}
