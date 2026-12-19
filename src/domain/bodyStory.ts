// Puts body tests, workouts and food on the same dates: what changed between tests, and what you were doing then.
// It reports patterns, never causes: one person's log can't prove why something changed.
import { completeReport, type BodyReport } from './bca'
import type { DayIntake } from './energy'
import { seriesByExercise, type LoggedWorkout } from './stats'
import { addDays, localDate } from './trend'

export type Test = { date: string; weightG: number | null; muscleG: number | null; fatG: number | null }
export type Stretch = {
  from: string
  to: string
  days: number
  weightG: number | null // changes, not totals
  muscleG: number | null
  fatG: number | null
  workouts: number
  workoutsPerWeek: number
  strengthPct: number | null // typical change in estimated max across lifts done at both ends
  loggedDays: number
  kcal: number | null // a day, only when enough days are logged
  proteinG: number | null
}
export type Finding = { title: string; text: string }

export const MIN_STRETCH_DAYS = 21 // closer tests mostly show water and food, not change
export const NOISE_G = 500 // a change smaller than this is "about the same"
const FOOD_SHARE = 0.4 // logged days needed before an average means anything

const dayCount = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
const minus = (b: number | null, a: number | null) => (a === null || b === null ? null : b - a)

export function toTests(reports: BodyReport[]): Test[] {
  return [...reports].sort((a, b) => a.date.localeCompare(b.date)).map((r) => {
    const full = completeReport(r)
    return { date: r.date, weightG: r.weightG, muscleG: r.smmG, fatG: full.fatMassG }
  })
}

// The newest test, then each earlier one at least three weeks before the one after it. Oldest first.
export function spacedTests(tests: Test[]): Test[] {
  const kept: Test[] = []
  for (const t of [...tests].reverse()) if (kept.length === 0 || dayCount(t.date, kept[0]!.date) >= MIN_STRETCH_DAYS) kept.unshift(t)
  return kept
}

// Best estimated max of each lift in the four weeks up to a date, compared between two dates
function strengthChange(series: ReturnType<typeof seriesByExercise>, from: string, to: string): number | null {
  const best = (points: { date: string; estMaxG: number }[], end: string) =>
    Math.max(0, ...points.filter((p) => localDate(new Date(p.date)) <= end && localDate(new Date(p.date)) > addDays(end, -28)).map((p) => p.estMaxG))
  const changes: number[] = []
  for (const points of series.values()) {
    const [a, b] = [best(points, from), best(points, to)]
    if (a > 0 && b > 0) changes.push((b / a - 1) * 100)
  }
  if (changes.length < 2) return null
  changes.sort((a, b) => a - b)
  const mid = changes.length / 2
  return Math.round((changes.length % 2 ? changes[Math.floor(mid)]! : (changes[mid - 1]! + changes[mid]!) / 2) * 10) / 10
}

export function describe(a: Test, b: Test, workouts: LoggedWorkout[], intake: DayIntake[]): Stretch {
  const days = Math.max(1, dayCount(a.date, b.date))
  const inside = (d: string) => d > a.date && d <= b.date
  const trained = workouts.filter((w) => inside(localDate(new Date(w.performedAt)))).length
  const food = intake.filter((d) => inside(d.day) && d.kcal > 0)
  const enough = food.length >= Math.max(5, days * FOOD_SHARE)
  const avg = (k: 'kcal' | 'proteinG') => (enough ? Math.round(food.reduce((s, d) => s + d[k], 0) / food.length) : null)
  return {
    from: a.date, to: b.date, days, weightG: minus(b.weightG, a.weightG), muscleG: minus(b.muscleG, a.muscleG), fatG: minus(b.fatG, a.fatG),
    workouts: trained, workoutsPerWeek: Math.round((trained / days) * 70) / 10, strengthPct: strengthChange(seriesByExercise(workouts), a.date, b.date),
    loggedDays: food.length, kcal: avg('kcal'), proteinG: avg('proteinG'),
  }
}

export function stretches(tests: Test[], workouts: LoggedWorkout[], intake: DayIntake[]): Stretch[] {
  const t = spacedTests(tests)
  return t.slice(1).map((b, i) => describe(t[i]!, b, workouts, intake))
}

const weighted = (list: Stretch[], of: (s: Stretch) => number | null): number | null => {
  const known = list.filter((s) => of(s) !== null)
  const days = known.reduce((n, s) => n + s.days, 0)
  return days === 0 ? null : known.reduce((n, s) => n + of(s)! * s.days, 0) / days
}

// What stands out, most useful first. `kg` and `date` format for the reader.
export function findings(all: Stretch[], kg: (g: number) => string, date: (d: string) => string): Finding[] {
  const out: Finding[] = []
  const last = all.at(-1)
  if (!last) return out
  const size = (g: number) => kg(Math.abs(g))
  const span = (s: Stretch) => `${date(s.from)} – ${date(s.to)}`
  const trained = (s: Stretch) => `${s.workoutsPerWeek} ${s.workoutsPerWeek === 1 ? 'workout' : 'workouts'} a week`

  if (last.muscleG !== null && last.fatG !== null) {
    const dir = (g: number) => (Math.abs(g) < NOISE_G ? 0 : Math.sign(g))
    const [m, f] = [dir(last.muscleG), dir(last.fatG)]
    const title =
      m > 0 && f < 0 ? 'Muscle up, fat down' : m > 0 && f > 0 ? 'Both muscle and fat went up' : m < 0 && f < 0 ? 'Both muscle and fat went down'
        : m < 0 && f > 0 ? 'Muscle down, fat up' : m > 0 ? 'Muscle up, fat steady' : f > 0 ? 'Fat up, muscle steady' : m < 0 ? 'Muscle down, fat steady' : f < 0 ? 'Fat down, muscle steady' : 'Holding steady'
    const tip =
      f > 0 && m <= 0 ? ' Eating a little less would stop the fat gain.' : m < 0 ? ' More regular training and protein help keep muscle.' : f > 0 ? ' Eating a little less would slow the fat gain.' : ''
    out.push({ title: `Latest: ${title.toLowerCase()}`, text: `${span(last)}: muscle ${last.muscleG >= 0 ? '+' : '−'}${size(last.muscleG)}, fat ${last.fatG >= 0 ? '+' : '−'}${size(last.fatG)}, with ${trained(last)}.${tip}` })
  }

  const known = all.filter((s) => s.muscleG !== null)
  const [up, down] = [known.filter((s) => s.muscleG! >= NOISE_G), known.filter((s) => s.muscleG! <= -NOISE_G)]
  if (up.length >= 2 && down.length >= 2) {
    const [a, b] = [weighted(up, (s) => s.workoutsPerWeek)!, weighted(down, (s) => s.workoutsPerWeek)!]
    if (a - b >= 0.5) out.push({ title: 'Training lines up with muscle', text: `You trained ${a.toFixed(1)}× a week in stretches where muscle went up, and ${b.toFixed(1)}× where it went down.` })
    const [pa, pb] = [weighted(up, (s) => s.proteinG), weighted(down, (s) => s.proteinG)]
    if (pa !== null && pb !== null && pa - pb >= 10) out.push({ title: 'Protein lines up with muscle', text: `You averaged ${Math.round(pa)} g a day when muscle went up, and ${Math.round(pb)} g when it went down.` })
  }
  if (known.length >= 3) {
    const sorted = [...known].sort((a, b) => b.muscleG! - a.muscleG!)
    const [best, worst] = [sorted[0]!, sorted.at(-1)!]
    if (best.muscleG! >= NOISE_G) out.push({ title: 'Best stretch for muscle', text: `${span(best)}: +${size(best.muscleG!)} muscle with ${trained(best)}${best.proteinG !== null ? ` and ${best.proteinG} g protein a day` : ''}.` })
    if (worst.muscleG! <= -NOISE_G && worst !== last) out.push({ title: 'Hardest stretch', text: `${span(worst)}: −${size(worst.muscleG!)} muscle with ${trained(worst)}${worst.proteinG !== null ? ` and ${worst.proteinG} g protein a day` : ''}.` })
  }
  if (all.every((s) => s.kcal === null)) out.push({ title: 'Food is the missing piece', text: 'Log your meals, or add past ones from Excel in the Food tab, to see how eating lines up with these changes.' })
  return out
}
