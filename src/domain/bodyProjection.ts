// Where fat and muscle could be over the next 12 weeks, as low / likely / high. Every step can be redone by hand.
import { fatRange } from './bca'
import type { Experience, Sex } from './profile'

export const PROJECTION_WEEKS = 12

// Muscle gained in a good month, as % of body weight (low–high), by training experience.
// Common coaching estimates for men; women gain about half as much in kg.
export const LEAN_PER_MONTH: Record<Experience, [number, number]> = {
  new: [0.5, 1.5], under_1y: [0.4, 1], '1_3y': [0.25, 0.75], '3y_plus': [0.1, 0.35],
}
const FEMALE_FACTOR = 0.5
export const FULL_SESSIONS = 4 // sessions a week that count as full training
const WEEKS_PER_MONTH = 4.345
const FAT_SPREAD = 0.2
const LEAN_LOSS_SHARE = 0.25 // share of lost weight that is muscle with no training at all

export type ProjectionInput = {
  sex: Sex
  ageYears: number
  experience: Experience
  leanKg: number
  fatKg: number
  weeklyChangeKg: number // scale change a week, from the energy balance in your logs
  sessionsPerWeek: number
  proteinShare: number // share of days the protein target was hit, 0–1
}
export type Scenario = 'as_is' | 'protein' | 'train4'
export const SCENARIO_LABELS: Record<Scenario, string> = { as_is: "As I'm going", protein: 'Hit protein daily', train4: 'Train 4× a week' }

export type Band = { low: number; likely: number; high: number }
export type WeekPoint = { week: number; leanKg: Band; fatKg: Band }
export type BodyProjection = { weeks: WeekPoint[]; effort: number; leanPerWeek: Band; fatPerWeek: Band; fatFloorPct: number; atFloor: boolean }

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

export function projectBody(i: ProjectionInput, scenario: Scenario = 'as_is'): BodyProjection {
  const training = clamp01((scenario === 'train4' ? Math.max(FULL_SESSIONS, i.sessionsPerWeek) : i.sessionsPerWeek) / FULL_SESSIONS)
  const protein = scenario === 'protein' ? 1 : clamp01(i.proteinShare)
  const effort = training * (0.5 + 0.5 * protein)
  const weight = i.leanKg + i.fatKg
  // Building muscle is slower while losing weight: full speed at maintenance or above, none at 1% of body weight a week
  const energy = i.weeklyChangeKg >= 0 ? 1 : clamp01(1 + i.weeklyChangeKg / (0.01 * weight))
  const [lo, hi] = LEAN_PER_MONTH[i.experience]
  const perWeek = (pct: number) => ((pct / 100) * weight * (i.sex === 'female' ? FEMALE_FACTOR : 1)) / WEEKS_PER_MONTH
  const loss = i.weeklyChangeKg < 0 ? i.weeklyChangeKg * LEAN_LOSS_SHARE * (1 - effort) : 0
  const lean = (pct: number) => perWeek(pct) * effort * energy + loss
  const leanPerWeek: Band = { low: lean(lo), likely: lean((lo + hi) / 2), high: lean(hi) }
  // Whatever the scale does that muscle doesn't explain is fat
  const fatLikely = i.weeklyChangeKg - leanPerWeek.likely
  const swing = Math.abs(fatLikely) * FAT_SPREAD
  const fatPerWeek: Band = { low: fatLikely - swing, likely: fatLikely, high: fatLikely + swing }

  const fatFloorPct = fatRange(i.sex, i.ageYears).low
  let atFloor = false
  const fatAt = (rate: number, leanKg: number, week: number) => {
    const raw = i.fatKg + rate * week
    const floor = Math.min(i.fatKg, (leanKg * fatFloorPct) / (100 - fatFloorPct)) // already under it: hold, don't go lower
    if (raw < floor && week > 0) atFloor = true
    return Math.max(floor, raw)
  }
  const weeks = Array.from({ length: PROJECTION_WEEKS + 1 }, (_, week) => {
    const l = (r: number) => i.leanKg + r * week
    const leanKg = { low: l(leanPerWeek.low), likely: l(leanPerWeek.likely), high: l(leanPerWeek.high) }
    return { week, leanKg, fatKg: { low: fatAt(fatPerWeek.low, leanKg.likely, week), likely: fatAt(fatPerWeek.likely, leanKg.likely, week), high: fatAt(fatPerWeek.high, leanKg.likely, week) } }
  })
  return { weeks, effort, leanPerWeek, fatPerWeek, fatFloorPct, atFloor }
}

// Between two whole weeks, for a smooth slider
export function projectionAt(p: BodyProjection, week: number): WeekPoint {
  const at = Math.min(PROJECTION_WEEKS, Math.max(0, week))
  const a = p.weeks[Math.floor(at)]!
  const b = p.weeks[Math.ceil(at)]!
  const f = at - a.week
  const mix = (x: Band, y: Band): Band => ({ low: x.low + (y.low - x.low) * f, likely: x.likely + (y.likely - x.likely) * f, high: x.high + (y.high - x.high) * f })
  return { week: at, leanKg: mix(a.leanKg, b.leanKg), fatKg: mix(a.fatKg, b.fatKg) }
}

// ---- Lifts ----

export type LiftPoint = { date: string; weightG: number } // heaviest set of a session
export type LiftProjection = { perWeekG: number; weeksFast: number; weeksSlow: number; sessions: number }
const MIN_SESSIONS = 4
const LIFT_SPREAD = 0.25

// Straight line through the last 12 weeks of working weights → weeks to a target, as a range.
// Null = not enough sessions, not going up, or more than a year away.
export function projectLift(points: LiftPoint[], targetG: number, today: string): LiftProjection | null {
  const day = (d: string) => Date.parse(d.slice(0, 10)) / 86_400_000
  const recent = points.filter((p) => day(today) - day(p.date) <= 84).sort((a, b) => a.date.localeCompare(b.date))
  if (recent.length < MIN_SESSIONS) return null
  const xs = recent.map((p) => day(p.date))
  if (xs.at(-1)! - xs[0]! < 14) return null
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = recent.reduce((a, p) => a + p.weightG, 0) / recent.length
  const perWeekG = Math.round((7 * xs.reduce((a, x, i) => a + (x - mx) * (recent[i]!.weightG - my), 0)) / xs.reduce((a, x) => a + (x - mx) ** 2, 0))
  const left = targetG - recent.at(-1)!.weightG
  if (perWeekG < 50 || left <= 0) return null
  const weeksFast = Math.max(1, Math.round(left / (perWeekG * (1 + LIFT_SPREAD))))
  const weeksSlow = Math.max(weeksFast, Math.round(left / (perWeekG * (1 - LIFT_SPREAD))))
  return weeksFast > 52 ? null : { perWeekG, weeksFast, weeksSlow, sessions: recent.length }
}

// The next round number worth chasing: 105 kg → 110 kg
export function nextTarget(currentG: number, stepG: number): number {
  return (Math.floor(currentG / stepG) + 1) * stepG
}
