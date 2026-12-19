// Profile + logs → what the target calculation needs. Null when something essential is missing.
import { currentReport, leanMassG } from '../domain/bca'
import { ageOn, type Profile } from '../domain/profile'
import { DEFAULT_ACTIVITY, DEFAULT_RATE, type TargetInputs } from '../domain/targets'
import { localDate, smoothWeights } from '../domain/trend'
import type { Insights } from '../data/insights'

export function targetInputs(p: Profile, d: Pick<Insights, 'today' | 'weights' | 'reports'>): TargetInputs | null {
  const trendG = smoothWeights(d.weights).at(-1)?.trendG ?? null
  const age = p.dateOfBirth ? ageOn(p.dateOfBirth, new Date(`${d.today}T12:00:00`)) : null
  if (!p.sex || age === null || !p.heightMm || trendG === null) return null
  const report = currentReport(d.reports, d.today)
  const lean = report ? leanMassG(report, trendG) : null
  const goal = p.goal ?? 'maintain'
  return {
    sex: p.sex, ageYears: age, heightCm: p.heightMm / 10, weightKg: trendG / 1000, leanMassKg: lean === null ? null : lean / 1000,
    bodyFatPct: report?.bodyFatPct ?? null, activityFactor: DEFAULT_ACTIVITY, goal, ratePerWeek: DEFAULT_RATE[goal],
  }
}

export const workoutDays = (d: Insights) => [...new Set(d.history.map((w) => localDate(new Date(w.performedAt))))]
export const plannedPerWeek = (d: Insights) => (d.program ? (d.program.schedule === 'weekdays' ? d.program.workouts.length : d.program.daysPerWeek) : null)
