// What your own logs say: real maintenance calories, and when you'd reach a goal weight.
// Nothing is shown until there are 14 days of food and 14 of weigh-ins.
import { KCAL_PER_KG, suggestTargets, type Suggestion, type TargetInputs, type TargetRow } from './targets'
import { addDays, type WeighIn } from './trend'

export const MIN_DAYS = 14
export const WINDOW_DAYS = 28
const MIN_DAY_KCAL = 500 // a day logged below this is almost certainly unfinished

export type DayIntake = { day: string; kcal: number; proteinG: number }

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

export type Estimate = {
  ok: true
  from: string
  to: string
  days: number
  foodDays: number
  weighIns: number
  avgIntake: number // kcal a day, over the logged days
  startG: number // smoothed weight at each end
  endG: number
  maintenance: number // kcal a day
  ratePerWeekG: number
  adherence: number // share of days with food logged
}
export type NotEnough = { ok: false; foodDays: number; weighIns: number }

// maintenance = average intake − (change in smoothed weight × 7,700 ÷ days).
// Here "smoothed" is the straight line that fits the weigh-ins best: the 10-day average used on the chart trails
// behind real change, which over a few weeks would make maintenance look hundreds of kcal off.
export function estimateMaintenance(weights: WeighIn[], intake: DayIntake[], today: string): Estimate | NotEnough {
  const to = addDays(today, -1) // today isn't finished yet
  const earliest = addDays(to, 1 - WINDOW_DAYS)
  const food = intake.filter((d) => d.day >= earliest && d.day <= to && d.kcal >= MIN_DAY_KCAL).sort((a, b) => a.day.localeCompare(b.day))
  const w = weights.filter((x) => x.date >= earliest && x.date <= to).sort((a, b) => a.date.localeCompare(b.date))
  const none: NotEnough = { ok: false, foodDays: food.length, weighIns: w.length }
  if (food.length < MIN_DAYS || w.length < MIN_DAYS) return none

  const from = w[0]!.date
  const last = w.at(-1)!.date
  const days = daysBetween(from, last)
  const eaten = food.filter((d) => d.day >= from && d.day <= last)
  if (eaten.length < MIN_DAYS || days < MIN_DAYS - 1) return none

  const xs = w.map((p) => daysBetween(from, p.date))
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = w.reduce((a, p) => a + p.grams, 0) / w.length
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (w[i]!.grams - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0) // g/day
  const startG = Math.round(my - slope * mx)
  const endG = Math.round(my + slope * (days - mx))
  const avgIntake = Math.round(eaten.reduce((a, d) => a + d.kcal, 0) / eaten.length)
  return {
    ok: true, from, to: last, days, foodDays: eaten.length, weighIns: w.length, avgIntake, startG, endG,
    maintenance: Math.round(avgIntake - (((endG - startG) / 1000) * KCAL_PER_KG) / days),
    ratePerWeekG: Math.round(((endG - startG) / days) * 7),
    adherence: Math.min(1, eaten.length / (days + 1)),
  }
}

// ---- Projection ----

export const MAX_WEEKS = 104
const MIN_RATE_G = 50 // under 50 g a week is holding steady, not heading anywhere

export type Projection =
  | { state: 'not_enough_data' }
  | { state: 'reached' }
  | { state: 'not_heading_there' }
  // Weeks and dates; null = more than two years away
  | { state: 'dates'; spread: number; best: string | null; likely: string | null; worst: string | null; weeks: { best: number; likely: number; worst: number } }

// How far best and worst sit from the likely rate: 20% at best, and wider the less of your food is logged
export const spreadFor = (adherence: number) => Math.round((0.2 + 0.5 * (1 - adherence)) * 100) / 100

export function projectGoal(e: Estimate | NotEnough, goalG: number, today: string): Projection {
  if (!e.ok) return { state: 'not_enough_data' }
  const left = goalG - e.endG
  if (Math.abs(left) < 200) return { state: 'reached' }
  if (Math.abs(e.ratePerWeekG) < MIN_RATE_G || Math.sign(left) !== Math.sign(e.ratePerWeekG)) return { state: 'not_heading_there' }
  const spread = spreadFor(e.adherence)
  const weeksAt = (factor: number) => Math.round((left / (e.ratePerWeekG * factor)) * 10) / 10
  const weeks = { best: weeksAt(1 + spread), likely: weeksAt(1), worst: weeksAt(1 - spread) }
  const date = (n: number) => (n > MAX_WEEKS ? null : addDays(today, Math.round(n * 7)))
  return { state: 'dates', spread, best: date(weeks.best), likely: date(weeks.likely), worst: date(weeks.worst), weeks }
}

// ---- Adaptive targets ----

export const ADAPT_KCAL = 150

// A new target, only when your logs have disagreed with the current one by over 150 kcal, the same way, for two weeks
export function adaptiveProposal(
  weights: WeighIn[], intake: DayIntake[], target: TargetRow | null, inputs: TargetInputs, today: string,
): { estimate: Estimate; gap: number; suggestion: Suggestion } | null {
  if (!target?.tdee) return null
  const now = estimateMaintenance(weights, intake, today)
  const before = estimateMaintenance(weights, intake, addDays(today, -14))
  if (!now.ok || !before.ok) return null
  const gap = now.maintenance - target.tdee
  const gapBefore = before.maintenance - target.tdee
  if (Math.abs(gap) <= ADAPT_KCAL || Math.abs(gapBefore) <= ADAPT_KCAL || Math.sign(gap) !== Math.sign(gapBefore)) return null
  return { estimate: now, gap, suggestion: suggestTargets({ ...inputs, measuredTdeeKcal: now.maintenance }) }
}
