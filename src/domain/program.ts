import { nextState, type ExerciseState, type ProgressionRules } from './progression'

export type ExerciseKey = 'squat' | 'bench' | 'row' | 'ohp' | 'deadlift'
export type WorkoutType = 'A' | 'B'

export type ExerciseDef = {
  key: ExerciseKey
  name: string
  sets: number
  reps: number
  incrementG: number
  startWeightG: number
  demoId: string // folder name in free-exercise-db
}

export const EXERCISES: Record<ExerciseKey, ExerciseDef> = {
  squat: { key: 'squat', name: 'Squat', sets: 5, reps: 5, incrementG: 2500, startWeightG: 20000, demoId: 'Barbell_Squat' },
  bench: { key: 'bench', name: 'Bench press', sets: 5, reps: 5, incrementG: 2500, startWeightG: 20000, demoId: 'Barbell_Bench_Press_-_Medium_Grip' },
  row: { key: 'row', name: 'Barbell row', sets: 5, reps: 5, incrementG: 2500, startWeightG: 20000, demoId: 'Bent_Over_Barbell_Row' },
  ohp: { key: 'ohp', name: 'Overhead press', sets: 5, reps: 5, incrementG: 2500, startWeightG: 20000, demoId: 'Standing_Military_Press' },
  deadlift: { key: 'deadlift', name: 'Deadlift', sets: 1, reps: 5, incrementG: 5000, startWeightG: 40000, demoId: 'Barbell_Deadlift' },
}

export const WORKOUTS: Record<WorkoutType, ExerciseKey[]> = {
  A: ['squat', 'bench', 'row'],
  B: ['squat', 'ohp', 'deadlift'],
}

// Alternate A and B; a brand-new user starts with A
export function nextWorkoutType(last: WorkoutType | null): WorkoutType {
  return last === 'A' ? 'B' : 'A'
}

export function rulesFor(key: ExerciseKey): ProgressionRules {
  const { incrementG, sets, reps } = EXERCISES[key]
  return { incrementG, targetSets: sets, targetReps: reps }
}

// Tap cycle for a set: not done → full target → one less each tap → 0 → not done
export function nextTapValue(current: number | null, target: number): number | null {
  if (current === null) return target
  if (current === 0) return null
  return current - 1
}

// A set you didn't log is a set you missed
export function repsForSave(taps: (number | null)[]): number[] {
  return taps.map((reps) => reps ?? 0)
}

// Stored in grams for exact math, shown in kg for people
export function formatKg(grams: number): string {
  return `${grams / 1000} kg`
}

export function stateAfterSession(
  prior: ExerciseState | undefined,
  weightUsedG: number,
  taps: (number | null)[],
  key: ExerciseKey,
): ExerciseState {
  // A weight changed by hand is a fresh start, so old failures don't count against it
  const failStreak = prior && prior.workingWeightG === weightUsedG ? prior.failStreak : 0
  return nextState({ workingWeightG: weightUsedG, failStreak }, repsForSave(taps), rulesFor(key))
}
