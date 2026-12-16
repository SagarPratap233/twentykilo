// Epley estimate of a one-rep max: weight × (1 + reps / 30)
export function estimatedMaxG(weightG: number, reps: number): number {
  if (reps <= 0) return 0
  if (reps === 1) return weightG
  return Math.round(weightG * (1 + reps / 30))
}

export type LoggedSet = { exerciseKey: string; kind: string; weightG: number; done: number | null }
export type LoggedWorkout = { performedAt: string; sets: LoggedSet[] }
export type Point = { date: string; bestWeightG: number; bestReps: number; estMaxG: number }

// One point per workout per exercise (its best set by estimated max), oldest first
export function seriesByExercise(workouts: LoggedWorkout[]): Map<string, Point[]> {
  const oldestFirst = [...workouts].sort((a, b) => a.performedAt.localeCompare(b.performedAt))
  const series = new Map<string, Point[]>()
  for (const w of oldestFirst) {
    const best = new Map<string, Point>()
    for (const s of w.sets) {
      if (s.kind === 'timed' || s.done === null || s.done <= 0) continue
      const estMaxG = estimatedMaxG(s.weightG, s.done)
      const current = best.get(s.exerciseKey)
      if (!current || estMaxG > current.estMaxG) {
        best.set(s.exerciseKey, { date: w.performedAt, bestWeightG: s.weightG, bestReps: s.done, estMaxG })
      }
    }
    for (const [key, point] of best) series.set(key, [...(series.get(key) ?? []), point])
  }
  return series
}

// Heaviest working weight from the most recent session of each exercise
export function latestWorkingWeights(workouts: LoggedWorkout[]): Record<string, number> {
  const newestFirst = [...workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt))
  const result: Record<string, number> = {}
  for (const w of newestFirst) {
    const heaviest = new Map<string, number>()
    for (const s of w.sets) {
      if (s.done === null || !['work', 'top', 'amrap'].includes(s.kind)) continue
      heaviest.set(s.exerciseKey, Math.max(heaviest.get(s.exerciseKey) ?? 0, s.weightG))
    }
    for (const [key, weightG] of heaviest) {
      if (!(key in result)) result[key] = weightG
    }
  }
  return result
}

export const TOTAL_LIFTS = ['squat', 'bench', 'deadlift']

// Squat + bench + deadlift over time: after each workout, the sum of the latest best weight of each lift.
// Starts only once all three have been logged.
export function totalSeries(series: Map<string, Point[]>): { date: string; totalG: number }[] {
  const events = TOTAL_LIFTS.flatMap((lift) => (series.get(lift) ?? []).map((p) => ({ lift, p })))
  events.sort((a, b) => a.p.date.localeCompare(b.p.date))
  const latest = new Map<string, number>()
  const result: { date: string; totalG: number }[] = []
  for (const { lift, p } of events) {
    latest.set(lift, p.bestWeightG)
    if (latest.size < TOTAL_LIFTS.length) continue
    const totalG = [...latest.values()].reduce((a, b) => a + b, 0)
    const last = result[result.length - 1]
    if (last && last.date === p.date) last.totalG = totalG
    else result.push({ date: p.date, totalG })
  }
  return result
}
