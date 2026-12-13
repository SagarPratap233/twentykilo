import { supabase } from './supabase'
import type { ExerciseKey, WorkoutType } from '../domain/program'
import type { ExerciseState } from '../domain/progression'

export type StateMap = Partial<Record<ExerciseKey, ExerciseState>>
export type SavedExercise = { exerciseKey: ExerciseKey; weightG: number; reps: number[] }
export type NewState = { exerciseKey: ExerciseKey; state: ExerciseState }
export type HistoryItem = {
  id: string
  workoutType: WorkoutType
  performedAt: string
  exercises: SavedExercise[]
}

type StateRow = { exercise_key: ExerciseKey; working_weight_g: number; fail_streak: number }
type WorkoutRow = {
  id: string
  workout_type: WorkoutType
  performed_at: string
  workout_exercises: { exercise_key: ExerciseKey; weight_g: number; reps: number[] }[]
}

// RLS on the server limits all of these queries to the signed-in user's rows

export async function loadStates(): Promise<StateMap> {
  const { data, error } = await supabase
    .from('exercise_state')
    .select('exercise_key, working_weight_g, fail_streak')
  if (error) throw error
  const map: StateMap = {}
  for (const row of (data ?? []) as StateRow[]) {
    map[row.exercise_key] = { workingWeightG: row.working_weight_g, failStreak: row.fail_streak }
  }
  return map
}

export async function loadLastWorkoutType(): Promise<WorkoutType | null> {
  const { data, error } = await supabase
    .from('workouts')
    .select('workout_type')
    .order('performed_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as { workout_type: WorkoutType } | null)?.workout_type ?? null
}

export async function saveWorkout(
  workoutId: string,
  type: WorkoutType,
  exercises: SavedExercise[],
  states: NewState[],
): Promise<void> {
  const { error } = await supabase.rpc('save_workout', {
    p_workout_id: workoutId,
    p_workout_type: type,
    p_exercises: exercises.map((e) => ({ exercise_key: e.exerciseKey, weight_g: e.weightG, reps: e.reps })),
    p_states: states.map((s) => ({
      exercise_key: s.exerciseKey,
      working_weight_g: s.state.workingWeightG,
      fail_streak: s.state.failStreak,
    })),
  })
  // A 'false' result means "already saved" (a retry), which is also a success
  if (error) throw error
}

export async function loadHistory(): Promise<HistoryItem[]> {
  const { data, error } = await supabase
    .from('workouts')
    .select('id, workout_type, performed_at, workout_exercises(exercise_key, weight_g, reps)')
    .order('performed_at', { ascending: false })
    .limit(30)
  if (error) throw error
  return ((data ?? []) as WorkoutRow[]).map((w) => ({
    id: w.id,
    workoutType: w.workout_type,
    performedAt: w.performed_at,
    exercises: w.workout_exercises.map((e) => ({ exerciseKey: e.exercise_key, weightG: e.weight_g, reps: e.reps })),
  }))
}

export async function deleteMyData(userId: string): Promise<void> {
  // Deleting workouts also deletes their exercises (ON DELETE CASCADE)
  const workouts = await supabase.from('workouts').delete().eq('user_id', userId)
  if (workouts.error) throw workouts.error
  const states = await supabase.from('exercise_state').delete().eq('user_id', userId)
  if (states.error) throw states.error
}
