import { supabase } from './supabase'
import type { TargetRow } from '../domain/targets'

type TargetDb = { effective_from: string; kcal: number; protein_g: number; fat_g: number; carbs_g: number; method: 'calculated' | 'manual'; inputs: { tdee?: unknown; floor?: unknown; measuredTdeeKcal?: unknown } | null }

const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export async function loadTargets(): Promise<TargetRow[]> {
  const { data, error } = await supabase
    .from('targets')
    .select('effective_from, kcal, protein_g, fat_g, carbs_g, method, inputs')
    .order('effective_from', { ascending: true })
  if (error) throw error
  return ((data ?? []) as TargetDb[]).map((r) => ({
    effectiveFrom: r.effective_from, kcal: r.kcal, proteinG: r.protein_g, fatG: r.fat_g, carbsG: r.carbs_g, method: r.method,
    tdee: number(r.inputs?.tdee), floor: number(r.inputs?.floor), measured: number(r.inputs?.measuredTdeeKcal) !== null,
  }))
}

// Starts a new target today; setting it twice in a day replaces today's
export async function saveTarget(userId: string, t: TargetRow, inputs: Record<string, unknown>, belowFloorConfirmed: boolean): Promise<void> {
  const { error } = await supabase.from('targets').upsert({
    user_id: userId,
    effective_from: t.effectiveFrom,
    kcal: t.kcal,
    protein_g: t.proteinG,
    fat_g: t.fatG,
    carbs_g: t.carbsG,
    method: t.method,
    inputs,
    below_floor_confirmed: belowFloorConfirmed,
  })
  if (error) throw error
}
