import { kg } from './plates'
import type { Program } from './programs'

// One set as shown in a compact summary: reps (or seconds) at a weight; null reps = not done.
// label overrides the reps text (e.g. "8–12" for a rep range); group keeps a top set apart from its back-offs.
export type SummarySet = { weightG: number; reps: number | null; timed: boolean; label?: string; group?: string }

const weightLabel = (g: number) => (g === 0 ? 'BW' : `${kg(g)}kg`)

// "5×5 72.5kg" · "1×5 75kg, 3×8 65kg" · "5/5/4/– 55kg" · "3×60s" · "Skipped"
export function summarizeSets(sets: SummarySet[]): string {
  if (sets.length === 0) return ''
  if (sets.every((s) => s.reps === null)) return 'Skipped'
  if (sets.every((s) => s.timed)) {
    const secs = sets.map((s) => (s.reps === null ? '–' : String(s.reps)))
    return secs.every((x) => x === secs[0]) ? `${secs.length}×${secs[0]}s` : `${secs.join('/')}s`
  }
  const runs: { weightG: number; group: string | undefined; reps: string[] }[] = []
  for (const s of sets) {
    const reps = s.label ?? (s.reps === null ? '–' : String(s.reps))
    const last = runs[runs.length - 1]
    if (last && last.weightG === s.weightG && last.group === s.group) last.reps.push(reps)
    else runs.push({ weightG: s.weightG, group: s.group, reps: [reps] })
  }
  return runs
    .map((r) => {
      const same = r.reps.every((x) => x === r.reps[0])
      return `${same ? `${r.reps.length}×${r.reps[0]}` : r.reps.join('/')} ${weightLabel(r.weightG)}`
    })
    .join(', ')
}

const WORK_PER_SET_S = 45
const CHANGEOVER_S = 90 // moving between exercises, loading the bar
const WARMUP_S = 300

// Rough session length, so you know if it fits before you start
export function estimateDurationS(slots: { sets: number; restS: number; warmup: boolean }[]): number {
  return slots.reduce(
    (total, s) => total + s.sets * WORK_PER_SET_S + Math.max(0, s.sets - 1) * s.restS + CHANGEOVER_S + (s.warmup ? WARMUP_S : 0),
    0,
  )
}

// "45m", "1h 5m"
export function formatDuration(totalS: number): string {
  const minutes = Math.max(0, Math.round(totalS / 60))
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export type Upcoming = { index: number; date: Date | null }

// The next few workouts after the current one. Weekday programs get real dates; rotations just come in order.
export function upcomingWorkouts(p: Program, currentIndex: number, from: Date, count: number): Upcoming[] {
  const result: Upcoming[] = []
  if (p.workouts.length === 0) return result
  if (p.schedule === 'rotation') {
    for (let i = 1; i <= count; i++) {
      result.push({ index: (currentIndex + i) % p.workouts.length, date: null })
    }
    return result
  }
  const current = p.workouts[currentIndex]
  // Start counting from the current workout's day (today, or the next scheduled day)
  let offset = 0
  while (offset < 7 && current && (from.getDay() + offset) % 7 !== current.weekday) offset++
  for (let day = offset + 1; result.length < count && day <= offset + 28; day++) {
    const weekday = (from.getDay() + day) % 7
    const index = p.workouts.findIndex((w) => w.weekday === weekday)
    if (index !== -1) {
      const date = new Date(from)
      date.setDate(from.getDate() + day)
      result.push({ index, date })
    }
  }
  return result
}
