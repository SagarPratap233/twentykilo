// Everything the trend, projection and weekly cards calculate from, loaded together
import { supabase } from './supabase'
import { loadWeights } from './body'
import { loadReports } from './bodyReports'
import { loadTargets } from './targets'
import { loadPrograms, loadSettings } from './programs'
import { loadHistory, type HistoryWorkout } from './workouts'
import type { BodyReport } from '../domain/bca'
import type { DayIntake } from '../domain/energy'
import type { EntryItem } from '../domain/nutrition'
import type { Program } from '../domain/programs'
import type { TargetRow } from '../domain/targets'
import { addDays, localDate, type WeighIn } from '../domain/trend'

export type Insights = {
  today: string
  weights: WeighIn[]
  intake: DayIntake[]
  targets: TargetRow[]
  reports: BodyReport[]
  program: Program | null
  history: HistoryWorkout[] // newest first
}

export async function loadIntake(from: string, to: string): Promise<DayIntake[]> {
  const byDay = new Map<string, DayIntake>()
  for (let offset = 0; ; offset += 1000) { // the server sends at most 1000 rows at a time
    const { data, error } = await supabase.from('food_entries').select('day, kcal, protein_g').gte('day', from).lte('day', to).order('day').order('id').range(offset, offset + 999)
    if (error) throw error
    const rows = (data ?? []) as { day: string; kcal: number; protein_g: number }[]
    for (const r of rows) {
      const d = byDay.get(r.day) ?? { day: r.day, kcal: 0, proteinG: 0 }
      byDay.set(r.day, { day: r.day, kcal: d.kcal + Number(r.kcal), proteinG: d.proteinG + Number(r.protein_g) })
    }
    if (rows.length < 1000) break
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
}

export async function loadInsights(): Promise<Insights> {
  const today = localDate()
  const [weights, intake, targets, reports, programs, settings, history] = await Promise.all([
    loadWeights(), loadIntake(addDays(today, -60), today), loadTargets(), loadReports(), loadPrograms(), loadSettings(), loadHistory(100),
  ])
  return { today, weights, intake, targets, reports, program: programs.find((p) => p.id === settings.activeProgramId) ?? null, history }
}

// Everything back to the first body report, for "body, training and food together"
export async function loadStoryData(firstReport: string, today: string): Promise<{ intake: DayIntake[]; history: HistoryWorkout[] }> {
  const from = addDays(firstReport, -28)
  const history: HistoryWorkout[] = []
  const pages = async () => {
    for (let offset = 0; offset < 2000; offset += 200) {
      const page = await loadHistory(200, offset)
      history.push(...page)
      if (page.length < 200 || page.at(-1)!.performedAt.slice(0, 10) < from) return
    }
  }
  const [intake] = await Promise.all([loadIntake(firstReport, today), pages()])
  return { intake, history }
}

// Newest first, for "foods you often eat"
export async function loadRecentItems(sinceDay: string): Promise<EntryItem[]> {
  const { data, error } = await supabase.from('food_entries').select('items').gte('day', sinceDay).order('eaten_at', { ascending: false }).limit(200)
  if (error) throw error
  return ((data ?? []) as { items: EntryItem[] }[]).flatMap((r) => r.items)
}

// ---- Cards the user dismissed, kept on this phone ----

const DISMISS_KEY = 'twentykilo:dismissed:v1'
function readDismissed(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISS_KEY) ?? '{}') as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {}
  } catch {
    return {}
  }
}
export function isDismissed(card: string, today: string): boolean {
  const until = readDismissed()[card]
  return typeof until === 'string' && until > today
}
export function dismiss(card: string, today: string, days: number): void {
  const keep = Object.entries(readDismissed()).filter(([, until]) => until > today)
  try {
    localStorage.setItem(DISMISS_KEY, JSON.stringify({ ...Object.fromEntries(keep), [card]: addDays(today, days) }))
  } catch {
    // storage blocked: the card just comes back next time
  }
}
