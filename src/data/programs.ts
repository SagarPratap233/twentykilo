import { supabase } from './supabase'
import { validateProgram, type Program } from '../domain/programs'
import type { HeightUnit, WeightUnit } from '../domain/units'

type ProgramRow = { id: string; definition: Program }

export async function loadPrograms(): Promise<Program[]> {
  const { data, error } = await supabase.from('programs').select('id, definition').order('created_at', { ascending: true })
  if (error) throw error
  return ((data ?? []) as ProgramRow[]).map((row) => ({ ...row.definition, id: row.id }))
}

export async function saveProgram(program: Program): Promise<void> {
  // Validate here too, so nothing invalid ever reaches the database
  const problems = validateProgram(program)
  if (problems.length > 0) throw new Error(problems.join(' '))
  const { error } = await supabase.from('programs').upsert({
    id: program.id,
    name: program.name.trim(),
    definition: program,
    updated_at: new Date().toISOString(),
  })
  if (error) throw error
}

export async function deleteProgram(id: string): Promise<void> {
  const { error } = await supabase.from('programs').delete().eq('id', id)
  if (error) throw error
}

export type Settings = {
  activeProgramId: string | null
  nextWorkoutIndex: number
  weightUnit: WeightUnit
  heightUnit: HeightUnit
}

export async function loadSettings(): Promise<Settings> {
  const { data, error } = await supabase
    .from('user_settings')
    .select('active_program_id, next_workout_index, weight_unit, height_unit')
    .maybeSingle()
  if (error) throw error
  const row = data as { active_program_id: string | null; next_workout_index: number; weight_unit: WeightUnit; height_unit: HeightUnit } | null
  return {
    activeProgramId: row?.active_program_id ?? null,
    nextWorkoutIndex: row?.next_workout_index ?? 0,
    weightUnit: row?.weight_unit ?? 'kg',
    heightUnit: row?.height_unit ?? 'cm',
  }
}

// Switching programs starts at its first workout
export async function setActiveProgram(userId: string, programId: string): Promise<void> {
  const { error } = await supabase
    .from('user_settings')
    .upsert({ user_id: userId, active_program_id: programId, next_workout_index: 0 })
  if (error) throw error
}

// Synced to every device. History is untouched; only display and rounding change.
export async function saveUnits(userId: string, units: { weightUnit?: WeightUnit; heightUnit?: HeightUnit }): Promise<void> {
  const row: Record<string, unknown> = { user_id: userId }
  if (units.weightUnit) row.weight_unit = units.weightUnit
  if (units.heightUnit) row.height_unit = units.heightUnit
  const { error } = await supabase.from('user_settings').upsert(row)
  if (error) throw error
}
