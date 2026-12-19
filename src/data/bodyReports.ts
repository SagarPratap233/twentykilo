import { supabase } from './supabase'
import type { BodyReport, Segments } from '../domain/bca'

type ReportDb = {
  report_date: string; device: string | null; weight_g: number | null; smm_g: number | null; fat_mass_g: number | null
  body_fat_pct: number; visceral_level: number | null; bmr_kcal: number | null; tbw_g: number | null; segmental: Segments; source: BodyReport['source']
}

const n = (v: number | null) => (v === null ? null : Number(v))

export async function loadReports(): Promise<BodyReport[]> {
  const { data, error } = await supabase
    .from('body_reports')
    .select('report_date, device, weight_g, smm_g, fat_mass_g, body_fat_pct, visceral_level, bmr_kcal, tbw_g, segmental, source')
    .order('report_date', { ascending: true })
  if (error) throw error
  return ((data ?? []) as ReportDb[]).map((r) => ({
    date: r.report_date, device: r.device, weightG: r.weight_g, smmG: r.smm_g, fatMassG: r.fat_mass_g, bodyFatPct: Number(r.body_fat_pct),
    visceralLevel: n(r.visceral_level), bmrKcal: r.bmr_kcal, tbwG: r.tbw_g, segments: r.segmental ?? {}, source: r.source,
  }))
}

export async function saveReports(userId: string, reports: BodyReport[]): Promise<void> {
  const { error } = await supabase.from('body_reports').upsert(reports.map((r) => ({
    user_id: userId, report_date: r.date, device: r.device?.slice(0, 80) ?? null, weight_g: r.weightG, smm_g: r.smmG, fat_mass_g: r.fatMassG,
    body_fat_pct: r.bodyFatPct, visceral_level: r.visceralLevel, bmr_kcal: r.bmrKcal, tbw_g: r.tbwG, segmental: r.segments, source: r.source,
  })))
  if (error) throw error
}

export async function deleteReport(date: string): Promise<void> {
  const { error } = await supabase.from('body_reports').delete().eq('report_date', date)
  if (error) throw error
}
