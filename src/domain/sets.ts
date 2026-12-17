import { nextState, type ExerciseState } from './progression'
import { incrementForUnit, type Equipment, type WeightUnit } from './units'

// How the sets of one exercise are laid out
export type SetStructure =
  | { kind: 'straight'; sets: number; reps: number }
  | { kind: 'ascending'; sets: number; topReps: number; repStep: number; stepPercent: number }
  | { kind: 'reverse'; sets: number; topReps: number; repStep: number; stepPercent: number }
  | { kind: 'topBackoff'; topReps: number; backoffSets: number; backoffReps: number; backoffPercent: number }
  | { kind: 'repRange'; sets: number; minReps: number; maxReps: number }
  | { kind: 'amrap'; sets: number; reps: number }
  | { kind: 'timed'; sets: number; seconds: number }

export type StructureKind = SetStructure['kind']
export type ProgressionMethod = 'linear' | 'double' | 'topSet' | 'manual'
export type Progression = { method: ProgressionMethod; incrementG: number }
export type SetKind = 'work' | 'top' | 'backoff' | 'amrap' | 'timed'

export type PlannedSet = {
  kind: SetKind
  weightG: number
  target: number    // reps, or seconds for timed sets
  minTarget: number // lowest result that still counts as a hit (bottom of a rep range)
  extra?: boolean   // added mid-workout: saved to history, ignored by progression
}

// One more set like the last one, added during a workout
export function addExtraSet(planned: PlannedSet[]): PlannedSet[] {
  const last = planned[planned.length - 1]
  if (!last) return planned
  return [...planned, { ...last, extra: true }]
}

// Re-plan after a weight change, keeping any extra sets (at the new weight of the last planned set)
export function replanKeepingExtras(s: SetStructure, previous: PlannedSet[], workingG: number, stepG: number, floorG = 0): PlannedSet[] {
  const fresh = planSets(s, workingG, stepG, floorG)
  const last = fresh[fresh.length - 1]
  const extras = previous.filter((p) => p.extra)
  return last ? [...fresh, ...extras.map(() => ({ ...last, extra: true }))] : fresh
}

export const STRUCTURE_LABELS: Record<StructureKind, string> = {
  straight: 'Straight sets (same weight)',
  ascending: 'Ascending pyramid (weight goes up)',
  reverse: 'Reverse pyramid (heaviest first)',
  topBackoff: 'Top set + back-off sets',
  repRange: 'Rep range',
  amrap: 'Last set as many reps as possible',
  timed: 'Timed',
}

export const METHOD_LABELS: Record<ProgressionMethod, string> = {
  linear: 'Linear: add weight when every set is hit',
  double: 'Double: add weight when every set hits the top of the range',
  topSet: 'Top set decides',
  manual: 'Manual: I change the weight myself',
}

export function defaultStructure(kind: StructureKind): SetStructure {
  switch (kind) {
    case 'straight': return { kind, sets: 5, reps: 5 }
    case 'ascending': return { kind, sets: 4, topReps: 6, repStep: 2, stepPercent: 5 }
    case 'reverse': return { kind, sets: 3, topReps: 6, repStep: 2, stepPercent: 10 }
    case 'topBackoff': return { kind, topReps: 5, backoffSets: 3, backoffReps: 8, backoffPercent: 85 }
    case 'repRange': return { kind, sets: 3, minReps: 8, maxReps: 12 }
    case 'amrap': return { kind, sets: 3, reps: 5 }
    case 'timed': return { kind, sets: 3, seconds: 60 }
  }
}

// The structure suggests the natural way to progress
export function defaultMethod(kind: StructureKind): ProgressionMethod {
  if (kind === 'repRange') return 'double'
  if (kind === 'topBackoff') return 'topSet'
  if (kind === 'timed') return 'manual'
  return 'linear'
}

export function describeStructure(s: SetStructure): string {
  switch (s.kind) {
    case 'straight': return `${s.sets}×${s.reps}`
    case 'ascending': return `${s.sets} sets, pyramid up to ${s.topReps} reps`
    case 'reverse': return `${s.sets} sets, heaviest first (${s.topReps} reps)`
    case 'topBackoff': return `1×${s.topReps} + ${s.backoffSets}×${s.backoffReps} @ ${s.backoffPercent}%`
    case 'repRange': return `${s.sets}×${s.minReps}–${s.maxReps}`
    case 'amrap': return `${s.sets}×${s.reps}, last set max reps`
    case 'timed': return `${s.sets}×${s.seconds}s`
  }
}

export function roundTo(g: number, stepG: number): number {
  return stepG > 0 ? Math.round(g / stepG) * stepG : Math.round(g)
}

// A percentage of the working weight, rounded to the nearest loadable step (105 kg at 90% → 95 kg)
export function percentOf(workingG: number, percent: number, stepG: number): number {
  return roundTo((workingG * percent) / 100, stepG)
}

function times<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i))
}

function planned(kind: SetKind, weightG: number, target: number, minTarget = target): PlannedSet {
  return { kind, weightG, target, minTarget }
}

// What to do today, set by set. The working weight is always the heaviest set.
// floorG: lightest loadable weight, so back-offs and pyramids never drop below an empty barbell
export function planSets(s: SetStructure, workingG: number, stepG: number, floorG = 0): PlannedSet[] {
  return rawPlan(s, workingG, stepG).map((set) => (set.weightG < floorG ? { ...set, weightG: floorG } : set))
}

function rawPlan(s: SetStructure, workingG: number, stepG: number): PlannedSet[] {
  switch (s.kind) {
    case 'straight':
      return times(s.sets, () => planned('work', workingG, s.reps))
    case 'ascending':
      return times(s.sets, (i) => {
        const stepsBelowTop = s.sets - 1 - i
        const weightG = stepsBelowTop === 0 ? workingG : percentOf(workingG, 100 - s.stepPercent * stepsBelowTop, stepG)
        return planned('work', weightG, s.topReps + s.repStep * stepsBelowTop)
      })
    case 'reverse':
      return times(s.sets, (i) => {
        const weightG = i === 0 ? workingG : percentOf(workingG, 100 - s.stepPercent * i, stepG)
        return planned('work', weightG, s.topReps + s.repStep * i)
      })
    case 'topBackoff': {
      const backoffG = percentOf(workingG, s.backoffPercent, stepG)
      return [planned('top', workingG, s.topReps), ...times(s.backoffSets, () => planned('backoff', backoffG, s.backoffReps))]
    }
    case 'repRange':
      return times(s.sets, () => planned('work', workingG, s.maxReps, s.minReps))
    case 'amrap':
      return times(s.sets, (i) => planned(i === s.sets - 1 ? 'amrap' : 'work', workingG, s.reps))
    case 'timed':
      return times(s.sets, () => planned('timed', workingG, s.seconds))
  }
}

export function isHit(set: PlannedSet, value: number | null): boolean {
  return value !== null && value >= set.minTarget
}

// Tap cycle: not done → target → one less each tap → 0 → not done. Timed: target → 0 → not done.
export function nextTapValue(current: number | null, set: PlannedSet): number | null {
  if (current === null) return set.target
  if (current === 0) return null
  return set.kind === 'timed' ? 0 : current - 1
}

// Next state after a session. `done` lines up with `plannedSets`; null = not logged (counts as missed)
export function progressSlot(
  s: SetStructure,
  p: Progression,
  state: ExerciseState,
  plannedSets: PlannedSet[],
  done: (number | null)[],
  floorG: number,
  loadable?: { unit: WeightUnit; equipment: Equipment }, // round increments and deloads to this unit's plates
): ExerciseState {
  if (p.method === 'manual' || s.kind === 'timed') return state
  // Extra sets added mid-workout never affect progression
  const keep = plannedSets.map((set, i) => (set.extra ? -1 : i)).filter((i) => i !== -1)
  plannedSets = keep.map((i) => plannedSets[i]!)
  done = keep.map((i) => done[i] ?? null)
  const values = plannedSets.map((_, i) => done[i] ?? 0)
  // Turn each set into hit (1) or miss (0) so sets with different targets can share the linear rule
  const hits = plannedSets.map((set, i) => ((values[i] ?? 0) >= set.minTarget ? 1 : 0))
  // In lb mode a 2.5 kg increment becomes 5 lb, so the next weight is always loadable
  const incrementG = loadable ? incrementForUnit(p.incrementG, loadable.unit, loadable.equipment) : p.incrementG
  const rules = (targetSets: number) => ({ incrementG, targetSets, targetReps: 1, floorG, ...loadable })

  switch (p.method) {
    case 'linear':
      return nextState(state, hits, rules(plannedSets.length))
    case 'topSet':
      // Only the first (heaviest) set decides; the rest is volume work
      return nextState(state, hits.slice(0, 1), rules(1))
    case 'double': {
      const allTop = plannedSets.every((set, i) => (values[i] ?? 0) >= set.target)
      return allTop
        ? { workingWeightG: state.workingWeightG + incrementG, failStreak: 0 }
        : { ...state, failStreak: 0 }
    }
    default:
      return state
  }
}
