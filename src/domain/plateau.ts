// Spots when a lift or the scale has stopped moving. Only ever suggests; nothing changes by itself.
import type { Goal } from './profile'
import type { Program, Slot } from './programs'
import { addDays, weeklyRate, trendOn, type TrendPoint } from './trend'

type PlateauSet = { slotId: string | null; kind: string; target: number; done: number | null }
type PlateauWorkout = { performedAt: string; sets: PlateauSet[] }

export const STALL_SESSIONS = 3

// The same test progression uses: a top set decides alone; a rep range only needs its minimum
function missed(slot: Slot, sets: PlateauSet[]): boolean {
  const s = slot.structure
  const counted = s.kind === 'topBackoff' ? sets.filter((x) => x.kind === 'top') : sets
  return counted.some((x) => (x.done ?? 0) < (s.kind === 'repRange' ? Math.min(s.minReps, x.target) : x.target))
}

export type LiftPlateau = { slotId: string; exerciseId: string; workout: string; lowered: boolean }

export function stalledLifts(program: Program, history: PlateauWorkout[]): LiftPlateau[] {
  const newest = [...history].sort((a, b) => b.performedAt.localeCompare(a.performedAt))
  const out: LiftPlateau[] = []
  for (const w of program.workouts) {
    for (const slot of w.slots) {
      if (slot.structure.kind === 'timed') continue
      const sessions = newest.map((h) => h.sets.filter((s) => s.slotId === slot.id)).filter((s) => s.length > 0).slice(0, STALL_SESSIONS)
      if (sessions.length === STALL_SESSIONS && sessions.every((s) => missed(slot, s))) {
        // Linear and top-set progression already took 10% off after the third miss
        out.push({ slotId: slot.id, exerciseId: slot.exerciseId, workout: w.name, lowered: ['linear', 'topSet'].includes(slot.progression.method) })
      }
    }
  }
  return out
}

export const CUT_STEP_KCAL = 150

// On a cut, smoothed weight flat (or rising) over three weeks
export function weightPlateau(points: TrendPoint[], goal: Goal | null, today: string): boolean {
  if (goal !== 'cut' || trendOn(points, addDays(today, -21)) === null) return false
  if (points.filter((p) => p.date > addDays(today, -21) && p.date <= today).length < 9) return false // too few weigh-ins to tell
  const rate = weeklyRate(points, today, 3)
  return rate !== null && rate > -0.001
}

// 150 kcal less, taken from carbs; null when that would go under the safe minimum
export function lowerTarget<T extends { kcal: number; carbsG: number }>(t: T, floor: number): T | null {
  const kcal = t.kcal - CUT_STEP_KCAL
  return kcal < floor ? null : { ...t, kcal, carbsG: Math.max(0, Math.round(t.carbsG - CUT_STEP_KCAL / 4)) }
}
