import { findExercise, MUSCLES, type Exercise, type Muscle } from './catalog'
import type { Progression, SetStructure } from './sets'
import { floorG, formatWeight, incrementForUnit, roundToLoadable, type WeightUnit } from './units'

export type Goal = 'strength' | 'muscle' | 'both'

export type Slot = {
  id: string
  exerciseId: string
  structure: SetStructure
  progression: Progression
  restS: number
  warmup: boolean
  startWeightG: number // used until this slot has its own progress
}

export type ProgramWorkout = { id: string; name: string; weekday: number | null; slots: Slot[] } // weekday 0 = Sun

export type Program = {
  id: string
  name: string
  goal: Goal
  schedule: 'rotation' | 'weekdays'
  daysPerWeek: number // used for rotation programs
  workouts: ProgramWorkout[]
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const GOAL_LABELS: Record<Goal, string> = { strength: 'Strength', muscle: 'Muscle size', both: 'Strength + size' }

export function setCount(s: SetStructure): number {
  return s.kind === 'topBackoff' ? 1 + s.backoffSets : s.sets
}

function isInt(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max
}

export function structureProblem(s: SetStructure): string | null {
  switch (s.kind) {
    case 'straight':
    case 'amrap':
      return isInt(s.sets, 1, 10) && isInt(s.reps, 1, 50) ? null : 'use 1–10 sets and 1–50 reps.'
    case 'ascending':
    case 'reverse':
      if (!isInt(s.sets, 2, 8) || !isInt(s.topReps, 1, 30) || !isInt(s.repStep, 0, 10) || !isInt(s.stepPercent, 1, 30)) {
        return 'use 2–8 sets, 1–30 reps, a 0–10 rep step and a 1–30% weight step.'
      }
      return s.stepPercent * (s.sets - 1) <= 60 ? null : 'the lightest set would drop below 40%; use fewer sets or a smaller step.'
    case 'topBackoff':
      return isInt(s.topReps, 1, 30) && isInt(s.backoffSets, 1, 8) && isInt(s.backoffReps, 1, 30) && isInt(s.backoffPercent, 50, 99)
        ? null
        : 'use 1–30 top reps, 1–8 back-off sets of 1–30 reps, at 50–99%.'
    case 'repRange':
      return isInt(s.sets, 1, 10) && isInt(s.minReps, 1, 50) && isInt(s.maxReps, 1, 50) && s.minReps < s.maxReps
        ? null
        : 'use 1–10 sets and a rep range with the minimum below the maximum.'
    case 'timed':
      return isInt(s.sets, 1, 10) && isInt(s.seconds, 5, 600) ? null : 'use 1–10 sets of 5–600 seconds.'
  }
}

// Every problem in plain words; an empty list means the program can be saved
export function validateProgram(p: Program, unit: WeightUnit = 'kg'): string[] {
  const errors: string[] = []
  const name = p.name.trim()
  if (name.length === 0 || name.length > 60) errors.push('Program name must be 1–60 characters.')
  if (p.workouts.length < 1 || p.workouts.length > 7) errors.push('A program needs 1 to 7 workouts.')
  if (p.schedule === 'rotation' && !isInt(p.daysPerWeek, 1, 7)) errors.push('Training days per week must be 1–7.')
  if (p.schedule === 'weekdays') {
    const days = p.workouts.map((w) => w.weekday)
    if (days.some((d) => d === null)) errors.push('Pick a day for every workout.')
    else if (new Set(days).size !== days.length) errors.push('Two workouts are on the same day.')
  }
  for (const w of p.workouts) {
    const label = w.name.trim() || 'Unnamed workout'
    if (w.name.trim().length === 0 || w.name.length > 60) errors.push(`${label}: name must be 1–60 characters.`)
    if (w.slots.length < 1 || w.slots.length > 15) errors.push(`${label}: add 1 to 15 exercises.`)
    for (const s of w.slots) {
      const exName = findExercise(s.exerciseId)?.name ?? s.exerciseId
      if (!findExercise(s.exerciseId)) errors.push(`${label}: unknown exercise "${s.exerciseId}".`)
      const problem = structureProblem(s.structure)
      if (problem) errors.push(`${label} › ${exName}: ${problem}`)
      if (!isInt(s.progression.incrementG, 0, 20000)) errors.push(`${label} › ${exName}: increment must be 0–${formatWeight(20000, unit)}.`)
      if (!isInt(s.restS, 0, 600)) errors.push(`${label} › ${exName}: rest must be 0–600 seconds.`)
      if (!isInt(s.startWeightG, 0, 500000)) errors.push(`${label} › ${exName}: starting weight must be 0–${formatWeight(500000, unit)}.`)
    }
  }
  return errors
}

// Which workout is up: next in rotation, or today's (else the next scheduled) for weekday programs
export function pickWorkout(p: Program, nextIndex: number, today: Date): { index: number; scheduledToday: boolean } {
  const count = p.workouts.length
  if (p.schedule === 'rotation') return { index: ((nextIndex % count) + count) % count, scheduledToday: true }
  const day = today.getDay()
  for (let offset = 0; offset < 7; offset++) {
    const index = p.workouts.findIndex((w) => w.weekday === (day + offset) % 7)
    if (index !== -1) return { index, scheduledToday: offset === 0 }
  }
  return { index: 0, scheduledToday: false }
}

export function nextRotationIndex(p: Program, index: number): number | null {
  return p.schedule === 'rotation' ? (index + 1) % p.workouts.length : null
}

// Sets per muscle per week, so the builder can flag muscles that get too little work
export function weeklySetsPerMuscle(p: Program): Record<Muscle, number> {
  const totals = Object.fromEntries(MUSCLES.map((m) => [m, 0])) as Record<Muscle, number>
  const timesPerWeek = p.schedule === 'rotation' ? p.daysPerWeek / Math.max(1, p.workouts.length) : 1
  for (const w of p.workouts) {
    for (const s of w.slots) {
      const ex = findExercise(s.exerciseId)
      if (!ex) continue
      for (const m of ex.muscles) totals[m] += setCount(s.structure) * timesPerWeek
    }
  }
  return totals
}

// Research-based defaults: heavy low reps for strength, a broad moderate range for size; longer rest for heavy work
export function suggestSlot(ex: Exercise, goal: Goal): Pick<Slot, 'structure' | 'progression' | 'restS'> {
  const progression = (method: Progression['method']): Progression => ({ method, incrementG: ex.incrementG })
  if (ex.id === 'plank') {
    return { structure: { kind: 'timed', sets: 3, seconds: 60 }, progression: { method: 'manual', incrementG: 0 }, restS: 60 }
  }
  const heavyBarbell = ex.type === 'compound' && ex.equipment === 'barbell'
  if (goal === 'strength') {
    return heavyBarbell
      ? { structure: { kind: 'straight', sets: 5, reps: 5 }, progression: progression('linear'), restS: 180 }
      : { structure: { kind: 'repRange', sets: 3, minReps: 8, maxReps: 12 }, progression: progression('double'), restS: 90 }
  }
  if (goal === 'muscle') {
    return ex.type === 'compound'
      ? { structure: { kind: 'repRange', sets: 3, minReps: 6, maxReps: 10 }, progression: progression('double'), restS: 120 }
      : { structure: { kind: 'repRange', sets: 3, minReps: 10, maxReps: 15 }, progression: progression('double'), restS: 90 }
  }
  return heavyBarbell
    ? { structure: { kind: 'topBackoff', topReps: 5, backoffSets: 3, backoffReps: 8, backoffPercent: 85 }, progression: progression('topSet'), restS: 180 }
    : { structure: { kind: 'repRange', sets: 3, minReps: 8, maxReps: 12 }, progression: progression('double'), restS: ex.type === 'compound' ? 120 : 90 }
}

export function newSlot(ex: Exercise, goal: Goal, id: string, startWeightG: number): Slot {
  return {
    id,
    exerciseId: ex.id,
    ...suggestSlot(ex, goal),
    warmup: ex.equipment === 'barbell' && ex.type === 'compound',
    startWeightG,
  }
}

// Snaps a slot's starting weight and increment to what can be loaded in this unit
// (a kg program viewed in lb shows 45 lb / 5 lb, not 44 lb / 5.5 lb). Timed slots are left alone.
export function slotForUnit(slot: Slot, unit: WeightUnit): Slot {
  const ex = findExercise(slot.exerciseId)
  if (!ex || slot.structure.kind === 'timed') return slot
  const startWeightG = Math.max(floorG(unit, ex.equipment), roundToLoadable(slot.startWeightG, unit, ex.equipment))
  const incrementG = incrementForUnit(slot.progression.incrementG, unit, ex.equipment)
  if (startWeightG === slot.startWeightG && incrementG === slot.progression.incrementG) return slot
  return { ...slot, startWeightG, progression: { ...slot.progression, incrementG } }
}

export function programForUnit(p: Program, unit: WeightUnit): Program {
  return { ...p, workouts: p.workouts.map((w) => ({ ...w, slots: w.slots.map((s) => slotForUnit(s, unit)) })) }
}
