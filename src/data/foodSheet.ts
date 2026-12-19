import { supabase } from './supabase'
import { loadEntries, loadMeasures, searchFoods, type FoodEntry } from './food'
import { buildDiary, diaryRows, SHEET_HEADERS, SHEET_HELP, type DiaryEntry, type SheetProblem, type SheetRow } from '../domain/foodSheet'
import { confidentMatch, sum, type Food } from '../domain/nutrition'
import { addDays, localDate } from '../domain/trend'

// Everything logged so far, plus room for more. The help and example are on the second sheet, so they are never read as meals.
export async function makeFoodSheet(): Promise<Blob> {
  const today = localDate()
  // Two years, a month at a time (the server sends at most 1000 rows at once)
  const months = await Promise.all(Array.from({ length: 24 }, (_, i) => loadEntries(addDays(today, -30 * i - 29), addDays(today, -30 * i))))
  const logged: FoodEntry[] = months.reverse().flat()
  const XLSX = await import('xlsx')
  const diary = XLSX.utils.aoa_to_sheet([SHEET_HEADERS, ...diaryRows(logged)])
  diary['!cols'] = [12, 12, 32, 9, 10, 10, 11, 10, 9, 10, 16].map((wch) => ({ wch }))
  const help = XLSX.utils.aoa_to_sheet(SHEET_HELP)
  help['!cols'] = [{ wch: 14 }, { wch: 12 }, { wch: 24 }]
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, diary, 'Food diary')
  XLSX.utils.book_append_sheet(book, help, 'How to fill in')
  return new Blob([XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

// Foods without calories are looked up in the app's own food list; only a clear match is used
export async function resolveDiary(rows: SheetRow[], userId: string): Promise<{ entries: DiaryEntry[]; problems: SheetProblem[]; lookedUp: number }> {
  const names = [...new Set(rows.filter((r) => !r.nutrients).map((r) => r.name.toLowerCase()))]
  const foods = new Map<string, Food | null>()
  for (let i = 0; i < names.length; i += 5) {
    await Promise.all(names.slice(i, i + 5).map(async (n) => foods.set(n, confidentMatch(n, await searchFoods(n)))))
  }
  return buildDiary(rows, foods, await loadMeasures(), userId)
}

// Returns the ids that were really new; meals already in the diary are left as they are
export async function saveDiary(entries: DiaryEntry[], onProgress: (done: number) => void): Promise<string[]> {
  const added: string[] = []
  for (let i = 0; i < entries.length; i += 200) {
    const { data, error } = await supabase.from('food_entries').upsert(
      entries.slice(i, i + 200).map((e) => {
        const t = sum(e.items.map((x) => x.nutrients))
        return { id: e.id, eaten_at: e.eatenAt, day: e.day, meal: e.meal, items: e.items, kcal: t.kcal, protein_g: t.proteinG, carbs_g: t.carbsG, fat_g: t.fatG, fibre_g: t.fibreG, source: 'manual' }
      }),
      { onConflict: 'id', ignoreDuplicates: true },
    ).select('id')
    if (error) throw error
    added.push(...((data ?? []) as { id: string }[]).map((r) => r.id))
    onProgress(Math.min(entries.length, i + 200))
  }
  return added
}

export async function undoDiary(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from('food_entries').delete().in('id', ids.slice(i, i + 100))
    if (error) throw error
  }
}
