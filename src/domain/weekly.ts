// Last week in numbers, Monday to Sunday, with one plain observation
import type { DayIntake } from './energy'
import { targetOn, type TargetRow } from './targets'
import { addDays, smoothWeights, trendOn, type WeighIn } from './trend'

// The most recent complete Monday–Sunday week
export function lastWeek(today: string): { from: string; to: string } {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() // 0 = Sunday
  const monday = addDays(today, -((weekday + 6) % 7))
  return { from: addDays(monday, -7), to: addDays(monday, -1) }
}

export type WeekSummary = {
  from: string
  to: string
  foodDays: number
  avgKcal: number | null
  targetKcal: number | null
  proteinDays: number | null // days within 5% of the protein target or over it; null without a target
  workouts: number
  planned: number | null
  weightChangeG: number | null
}

export function summarizeWeek(
  input: { weights: WeighIn[]; intake: DayIntake[]; targets: TargetRow[]; workoutDays: string[]; planned: number | null }, today: string,
): WeekSummary {
  const { from, to } = lastWeek(today)
  const inWeek = (d: string) => d >= from && d <= to
  const food = input.intake.filter((d) => inWeek(d.day) && d.kcal > 0)
  const target = targetOn(input.targets, to)
  const points = smoothWeights(input.weights)
  const weighed = points.some((p) => inWeek(p.date))
  const start = trendOn(points, addDays(from, -1))
  const end = trendOn(points, to)
  return {
    from, to, foodDays: food.length,
    avgKcal: food.length > 0 ? Math.round(food.reduce((a, d) => a + d.kcal, 0) / food.length) : null,
    targetKcal: target?.kcal ?? null,
    proteinDays: food.length > 0 && food.some((d) => targetOn(input.targets, d.day))
      ? food.filter((d) => { const t = targetOn(input.targets, d.day); return t !== null && d.proteinG >= t.proteinG * 0.95 }).length
      : null,
    workouts: input.workoutDays.filter(inWeek).length,
    planned: input.planned,
    weightChangeG: weighed && start !== null && end !== null ? end - start : null,
  }
}

export const hasWeek = (s: WeekSummary) => s.foodDays > 0 || s.workouts > 0 || s.weightChangeG !== null

// The one thing most worth saying, in order of how much it helps
export function observation(s: WeekSummary): string {
  if (s.planned !== null && s.workouts >= s.planned && s.proteinDays !== null && s.proteinDays >= 5) return 'Every planned workout done and protein on point most days. Keep this going.'
  if (s.planned !== null && s.workouts === 0) return 'No workouts last week. One session this week gets you moving again.'
  if (s.foodDays > 0 && s.foodDays < 4) return 'Food was logged on only a few days, so the averages are rough. Logging more days makes your targets smarter.'
  if (s.proteinDays !== null && s.proteinDays < 4) return 'Protein was short on most days. Adding one protein-rich food to breakfast is the easiest fix.'
  if (s.planned !== null && s.workouts >= s.planned) return 'Every planned workout done. Nice consistency.'
  if (s.avgKcal !== null && s.targetKcal !== null && s.avgKcal > s.targetKcal * 1.1) return 'Calories ran above target on average. Check the biggest meal of the week for an easy swap.'
  if (s.avgKcal !== null && s.targetKcal !== null && Math.abs(s.avgKcal / s.targetKcal - 1) <= 0.05) return 'Your average calories landed right on target.'
  return 'Steady week. Keep logging and the trends get more accurate.'
}
