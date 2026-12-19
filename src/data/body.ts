import { supabase } from './supabase'
import type { WeighIn } from '../domain/trend'

export type Measurement = {
  date: string
  waistMm: number | null
  chestMm: number | null
  hipsMm: number | null
  armMm: number | null
  thighMm: number | null
}

export async function loadWeights(sinceDate?: string): Promise<WeighIn[]> {
  let q = supabase.from('body_weights').select('date, grams').order('date', { ascending: true })
  if (sinceDate) q = q.gte('date', sinceDate)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as WeighIn[]
}

// A second weigh-in the same day replaces the first
export async function saveWeight(userId: string, date: string, grams: number): Promise<void> {
  const { error } = await supabase.from('body_weights').upsert({ user_id: userId, date, grams })
  if (error) throw error
}

// Weights from body reports, only for days without a weigh-in
export async function addMissingWeights(userId: string, list: WeighIn[]): Promise<void> {
  if (list.length === 0) return
  const { error } = await supabase.from('body_weights').upsert(list.map((w) => ({ user_id: userId, ...w })), { onConflict: 'user_id,date', ignoreDuplicates: true })
  if (error) throw error
}

export async function deleteWeight(date: string): Promise<void> {
  const { error } = await supabase.from('body_weights').delete().eq('date', date)
  if (error) throw error
}

type MeasurementDb = { date: string; waist_mm: number | null; chest_mm: number | null; hips_mm: number | null; arm_mm: number | null; thigh_mm: number | null }

export async function loadMeasurements(): Promise<Measurement[]> {
  const { data, error } = await supabase
    .from('measurements')
    .select('date, waist_mm, chest_mm, hips_mm, arm_mm, thigh_mm')
    .order('date', { ascending: true })
  if (error) throw error
  return ((data ?? []) as MeasurementDb[]).map((r) => ({
    date: r.date, waistMm: r.waist_mm, chestMm: r.chest_mm, hipsMm: r.hips_mm, armMm: r.arm_mm, thighMm: r.thigh_mm,
  }))
}

export async function saveMeasurement(userId: string, m: Measurement): Promise<void> {
  const { error } = await supabase.from('measurements').upsert({
    user_id: userId, date: m.date, waist_mm: m.waistMm, chest_mm: m.chestMm, hips_mm: m.hipsMm, arm_mm: m.armMm, thigh_mm: m.thighMm,
  })
  if (error) throw error
}

export async function deleteMeasurement(date: string): Promise<void> {
  const { error } = await supabase.from('measurements').delete().eq('date', date)
  if (error) throw error
}
