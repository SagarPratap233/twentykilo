// One day of food against its target: shared by the Food tab and the ring on Today
import { loadEntries, type FoodEntry } from './food'
import { loadTargets } from './targets'
import { sum, type Nutrients } from '../domain/nutrition'
import { targetOn, type TargetRow } from '../domain/targets'

export type FoodDay = { day: string; entries: FoodEntry[]; totals: Nutrients; target: TargetRow | null }

export async function loadFoodDay(day: string): Promise<FoodDay> {
  const [entries, targets] = await Promise.all([loadEntries(day, day), loadTargets()])
  return { day, entries, totals: sum(entries.map((e) => e.totals)), target: targetOn(targets, day) }
}
