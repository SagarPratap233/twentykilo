import { supabase } from './supabase'
import type { ExerciseState } from '../domain/progression'
import type { SetKind } from '../domain/sets'

export type SlotStates = Record<string, ExerciseState>

export type SetRow = {
  slotId: string | null
  exerciseKey: string
  position: number
  kind: SetKind
  weightG: number
  target: number
  done: number | null
}

export type HistoryWorkout = {
  id: string
  name: string
  performedAt: string
  notes: string | null
  durationS: number | null
  sets: SetRow[]
}

export type SessionToSave = {
  workoutId: string
  programId: string
  workoutName: string
  notes: string
  durationS: number
  sets: SetRow[]
  states: { slotId: string; state: ExerciseState }[]
  nextIndex: number | null
}

type SetDb = { slot_id: string | null; exercise_key: string; position: number; kind: SetKind; weight_g: number; target: number; done: number | null }
type WorkoutDb = {
  id: string
  workout_name: string | null
  workout_type: string | null
  performed_at: string
  notes: string | null
  duration_s: number | null
  workout_sets: SetDb[]
}

// RLS on the server limits every query here to the signed-in user's rows

export async function loadSlotStates(): Promise<SlotStates> {
  const { data, error } = await supabase.from('slot_state').select('slot_id, working_weight_g, fail_streak')
  if (error) throw error
  const states: SlotStates = {}
  for (const row of (data ?? []) as { slot_id: string; working_weight_g: number; fail_streak: number }[]) {
    states[row.slot_id] = { workingWeightG: row.working_weight_g, failStreak: row.fail_streak }
  }
  return states
}

export async function saveSession(s: SessionToSave): Promise<void> {
  const { error } = await supabase.rpc('save_session', {
    p_workout: {
      id: s.workoutId,
      program_id: s.programId,
      workout_name: s.workoutName,
      notes: s.notes,
      duration_s: s.durationS,
    },
    p_sets: s.sets.map((x) => ({
      slot_id: x.slotId,
      exercise_key: x.exerciseKey,
      position: x.position,
      kind: x.kind,
      weight_g: x.weightG,
      target: x.target,
      done: x.done,
    })),
    p_states: s.states.map((x) => ({
      slot_id: x.slotId,
      working_weight_g: x.state.workingWeightG,
      fail_streak: x.state.failStreak,
    })),
    p_next_index: s.nextIndex,
  })
  // A 'false' result means "already saved" (a retry), which is also a success
  if (error) throw error
}

// Newest first. offset pages backwards through older workouts.
export async function loadHistory(limit: number, offset = 0): Promise<HistoryWorkout[]> {
  const { data, error } = await supabase
    .from('workouts')
    .select('id, workout_name, workout_type, performed_at, notes, duration_s, workout_sets(slot_id, exercise_key, position, kind, weight_g, target, done)')
    .order('performed_at', { ascending: false })
    .range(offset, offset + limit - 1)
  if (error) throw error
  return ((data ?? []) as WorkoutDb[]).map((w) => ({
    id: w.id,
    name: w.workout_name ?? (w.workout_type ? `Workout ${w.workout_type}` : 'Workout'),
    performedAt: w.performed_at,
    notes: w.notes,
    durationS: w.duration_s,
    sets: [...w.workout_sets]
      .sort((a, b) => a.position - b.position)
      .map((x) => ({
        slotId: x.slot_id,
        exerciseKey: x.exercise_key,
        position: x.position,
        kind: x.kind,
        weightG: x.weight_g,
        target: x.target,
        done: x.done,
      })),
  }))
}

export async function deleteWorkout(id: string): Promise<void> {
  // Its sets are deleted too (ON DELETE CASCADE)
  const { error } = await supabase.from('workouts').delete().eq('id', id)
  if (error) throw error
}

export async function deleteMyData(userId: string): Promise<void> {
  for (const table of ['workouts', 'slot_state', 'exercise_state', 'user_settings', 'programs']) {
    const { error } = await supabase.from(table).delete().eq('user_id', userId)
    if (error) throw error
  }
}
