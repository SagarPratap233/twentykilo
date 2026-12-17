// AI food-logging evaluation against staging: npm run eval:meals
// Runs each meal in meals.json through ai-parse (meal_text, then meal_match when needed) and the app's own
// matching and gram logic, then reports protein and kcal error per meal. Skipped unless EVAL_EMAIL and
// EVAL_PASSWORD (a test account on staging, with AI consent) are set in .env. Uses that account's AI allowance.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { newDraftItem, resolveItem } from '../../src/domain/mealDraft'
import { confidentMatch, rankFoods, sum, type Food, type Measure } from '../../src/domain/nutrition'

type EvalMeal = { text: string; expected: { kcal: number; protein_g: number }; weighed: boolean }
const meals = (JSON.parse(readFileSync(join(process.cwd(), 'tests/eval/meals.json'), 'utf8')) as { meals: EvalMeal[] }).meals

const env = process.env
const ready = Boolean(env.EVAL_EMAIL && env.EVAL_PASSWORD && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY)

describe.skipIf(!ready)('AI meal logging on staging', () => {
  it('protein within ±10% for at least 9 of 10 meals', { timeout: 600_000 }, async () => {
    const supabase = createClient(env.VITE_SUPABASE_URL!, env.VITE_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: env.EVAL_EMAIL!, password: env.EVAL_PASSWORD! })
    if (signInError) throw signInError

    const { data: measureRows } = await supabase.from('household_measures').select('user_id, food_id, unit, grams')
    const measures: Measure[] = ((measureRows ?? []) as { user_id: string | null; food_id: number | null; unit: string; grams: number }[])
      .map((r) => ({ foodId: r.food_id, unit: r.unit, grams: Number(r.grams), mine: r.user_id !== null }))
    const search = async (q: string): Promise<Food[]> => {
      const { data } = await supabase.rpc('search_foods', { p_query: q, p_limit: 15 })
      return ((data ?? []) as { id: number; name: string; synonyms: string[]; source: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number; fibre_g: number }[])
        .map((r) => ({ id: r.id, name: r.name, synonyms: r.synonyms, source: r.source, kcal: Number(r.kcal), proteinG: Number(r.protein_g), carbsG: Number(r.carbs_g), fatG: Number(r.fat_g), fibreG: Number(r.fibre_g) }))
    }
    const ai = async <T,>(action: string, payload: unknown): Promise<T> => {
      const { data, error } = await supabase.functions.invoke('ai-parse', { body: { action, payload } })
      if (error) throw error
      return (data as { data: T }).data
    }

    const rows: { meal: string; ms: number; kcal: number; expKcal: number; protein: number; expProtein: number; unmatched: string[] }[] = []
    for (const meal of meals) {
      const started = Date.now()
      const parsed = await ai<{ items: { name: string; quantity: number; unit: string; preparation: string | null; confidence: number }[] }>('meal_text', { text: meal.text })
      const drafts = await Promise.all(parsed.items.map(async (i) => {
        const candidates = rankFoods(i.name, await search(i.name)).slice(0, 5)
        return newDraftItem(i.name, i.quantity, i.unit.toLowerCase(), { preparation: i.preparation, confidence: i.confidence, candidates, food: confidentMatch(i.name, candidates) })
      }))
      const unclear = drafts.map((d, index) => ({ d, index })).filter(({ d }) => !d.food && d.candidates.length > 0)
      if (unclear.length > 0) {
        const m = await ai<{ matches: { index: number; food_id: number | null }[] }>('meal_match', {
          items: unclear.map(({ d }) => ({ name: d.said, preparation: d.preparation, candidates: d.candidates.map((c) => ({ id: c.id, name: c.name })) })),
        })
        for (const x of m.matches) {
          const t = unclear[x.index]
          const pick = t?.d.candidates.find((c) => c.id === x.food_id)
          if (t && pick) drafts[t.index] = { ...t.d, food: pick }
        }
      }
      const ms = Date.now() - started
      const resolved = drafts.map((d) => resolveItem(d, measures))
      const total = sum(resolved.flatMap((r) => ('item' in r ? [r.item.nutrients] : [])))
      rows.push({
        meal: meal.text, ms, kcal: total.kcal, expKcal: meal.expected.kcal, protein: total.proteinG, expProtein: meal.expected.protein_g,
        unmatched: drafts.filter((d, i) => 'problem' in resolved[i]!).map((d) => d.said),
      })
    }

    const pct = (a: number, b: number) => (b === 0 ? 0 : ((a - b) / b) * 100)
    console.table(rows.map((r) => ({
      meal: r.meal.slice(0, 40), seconds: (r.ms / 1000).toFixed(1),
      protein: `${r.protein} / ${r.expProtein} (${pct(r.protein, r.expProtein).toFixed(0)}%)`,
      kcal: `${r.kcal} / ${r.expKcal} (${pct(r.kcal, r.expKcal).toFixed(0)}%)`,
      needs_review: r.unmatched.join(', '),
    })))
    const within = rows.filter((r) => Math.abs(pct(r.protein, r.expProtein)) <= 10).length
    console.log(`Protein within ±10% before review: ${within} of ${rows.length}. Median time: ${(rows.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rows.length / 2)]! / 1000).toFixed(1)} s`)
    expect(within).toBeGreaterThanOrEqual(Math.ceil(rows.length * 0.9))
  })
})
