// The food diary as a spreadsheet: what the app writes, and how a filled-in one (or another app's export) is read back.
import { parseDate, stableId, type Table } from './importMapping'
import { gramsFor, nutrientsFor, MEAL_LABELS, type EntryItem, type Food, type Meal, type Measure, type Nutrients } from './nutrition'
import { localDate } from './trend'

export const SHEET_HEADERS = ['Date', 'Meal', 'Food', 'Amount', 'Unit', 'Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Fibre (g)', 'ID (leave this)']
export const SHEET_HELP: string[][] = [
  ['How to fill in the Food diary sheet'],
  [''],
  ['1. Use one row for each food. The newest day can go anywhere; order doesn’t matter.'],
  ['2. Date: like 2026-12-01. Meal: Breakfast, Lunch, Dinner or Snacks.'],
  ['3. Amount and Unit: like 150 and g, 2 and roti, 1 and katori.'],
  ['4. Calories: fill them in if you know them. If you leave them empty, the app looks the food up and tells you which ones it couldn’t find.'],
  ['5. Leave the ID column as it is. New rows don’t need one.'],
  ['6. Save the file, then in TwentyKilo: Food > Add past meals from Excel > Choose the file.'],
  [''],
  ['Example'],
  ['Date', 'Meal', 'Food', 'Amount', 'Unit', 'Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Fibre (g)'],
  ['2026-12-01', 'Breakfast', 'Oats with milk', '1', 'bowl', '310', '13', '48', '7', '6'],
  ['2026-12-01', 'Lunch', 'Roti', '3', 'roti', '', '', '', '', ''],
]

export type DiaryEntry = { id: string; eatenAt: string; day: string; meal: Meal; items: EntryItem[] }

export function diaryRows(entries: DiaryEntry[]): (string | number)[][] {
  return entries.flatMap((e) => e.items.map((i, n) => [
    e.day, MEAL_LABELS[e.meal], i.name, i.quantity, i.unit, i.nutrients.kcal, i.nutrients.proteinG, i.nutrients.carbsG, i.nutrients.fatG, i.nutrients.fibreG, `${e.id}#${n}`,
  ]))
}

// ---- Reading ----

export type SheetRow = { row: number; day: string; meal: Meal; name: string; quantity: number; unit: string; nutrients: Nutrients | null; entryId: string | null }
export type SheetProblem = { row: number; reason: string }

const COLUMNS = {
  date: /^(date|day)\b/i, meal: /^(meal|type)/i, name: /^(food|name|item|dish|description)/i, amount: /^(amount|quantity|qty|servings?)\b/i, unit: /^(unit|measure)/i,
  kcal: /calor|kcal|^energy/i, protein: /protein/i, carbs: /^(total )?carb/i, fat: /^(total )?fat\b/i, fibre: /fib(re|er)/i, id: /^id\b/i,
} as const
const MAX = { kcal: 5000, proteinG: 500, carbsG: 1000, fatG: 500, fibreG: 200 } as const
const UUID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(#\d+)?$/i

// null = empty; NaN = there, but not a number. "1,234" is a thousand, "2,5" is two and a half.
function num(cell: string): number | null {
  const v = cell.trim()
  if (v === '' || v === '-') return null
  const m = /^(\d+(?:[.,]\d+)*)\s*(g|kcal|cal)?$/i.exec(v)
  return m ? Number(m[1]!.replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')) : NaN
}

export function mealFrom(cell: string): Meal {
  const v = cell.toLowerCase()
  if (/snack|tea|evening/.test(v)) return 'snack'
  if (/breakfast/.test(v)) return 'breakfast'
  if (/lunch/.test(v)) return 'lunch'
  return /dinner|supper/.test(v) ? 'dinner' : 'snack'
}

// Null when it isn't a food diary: no date, or neither foods nor calories
export function readSheet(t: Table, today: string): { rows: SheetRow[]; problems: SheetProblem[] } | null {
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, re]) => [k, t.headers.findIndex((h) => re.test(h.trim()))])) as Record<keyof typeof COLUMNS, number>
  if (col.date < 0 || (col.name < 0 && col.kcal < 0)) return null
  const kj = /kj/i.test(t.headers[col.kcal] ?? '')
  const monthFirst = t.rows.some((r) => Number(/^\d{1,2}[/.-](\d{1,2})/.exec(r[col.date] ?? '')?.[1] ?? 0) > 12)
  const rows: SheetRow[] = []
  const problems: SheetProblem[] = []
  t.rows.forEach((cells, i) => {
    const row = i + 2 // as numbered in the spreadsheet
    const cell = (k: keyof typeof COLUMNS) => (col[k] < 0 ? '' : (cells[col[k]] ?? '').trim())
    const bad = (reason: string) => void problems.push({ row, reason })
    if (/^totals?\b/i.test(cell('date')) || (cell('name') === '' && cell('kcal') === '')) return // a totals line or a half-empty row
    const iso = parseDate(cell('date'), monthFirst ? 'MM/DD/YYYY' : 'DD/MM/YYYY')
    const day = iso && localDate(new Date(iso))
    if (!day) return bad(`can't read the date “${cell('date')}”`)
    if (day > today) return bad('the date is in the future')
    const meal = mealFrom(cell('meal'))
    const name = (cell('name') || `${MEAL_LABELS[meal]} (imported)`).slice(0, 80)
    const quantity = num(cell('amount')) ?? 1
    if (!(quantity > 0 && quantity <= 10_000)) return bad(`can't read the amount “${cell('amount')}”`)
    let nutrients: Nutrients | null = null
    const kcal = num(cell('kcal'))
    if (kcal !== null) {
      const n = { kcal: Math.round(kj ? kcal / 4.184 : kcal), proteinG: num(cell('protein')) ?? 0, carbsG: num(cell('carbs')) ?? 0, fatG: num(cell('fat')) ?? 0, fibreG: num(cell('fibre')) ?? 0 }
      for (const k of Object.keys(MAX) as (keyof typeof MAX)[]) if (!(n[k] >= 0 && n[k] <= MAX[k])) return bad(`the numbers for ${name} don't look right`)
      nutrients = n
    }
    rows.push({ row, day, meal, name, quantity, unit: (cell('unit') || 'serving').toLowerCase().slice(0, 20), nutrients, entryId: UUID.exec(cell('id'))?.[1]?.toLowerCase() ?? null })
  })
  return { rows, problems }
}

const HOUR: Record<Meal, string> = { breakfast: '08', lunch: '13', snack: '17', dinner: '20' }

// Rows → entries. Ids come from the content, so adding the same file again adds nothing, and a file with new rows adds only those.
export function buildDiary(rows: SheetRow[], foods: Map<string, Food | null>, measures: Measure[], userId: string): { entries: DiaryEntry[]; problems: SheetProblem[]; lookedUp: number } {
  const problems: SheetProblem[] = []
  const entries = new Map<string, DiaryEntry>()
  const seen = new Map<string, number>()
  let lookedUp = 0
  for (const r of rows) {
    const food = r.nutrients ? null : (foods.get(r.name.toLowerCase()) ?? null)
    const grams = gramsFor(r.quantity, r.unit, food?.id ?? null, measures)
    let nutrients = r.nutrients
    if (!nutrients) {
      if (!food) { problems.push({ row: r.row, reason: `add calories for ${r.name}` }); continue }
      if (!grams || grams.grams > 5000) { problems.push({ row: r.row, reason: `write the amount of ${r.name} in grams, or add calories` }); continue }
      nutrients = nutrientsFor(food, grams.grams)
      lookedUp++
    }
    const content = [userId, r.day, r.meal, r.name.toLowerCase(), r.quantity, r.unit, r.nutrients?.kcal ?? '', r.nutrients?.proteinG ?? ''].join('|')
    const nth = seen.get(content) ?? 0 // two identical rows are two helpings
    seen.set(content, nth + 1)
    const id = r.entryId ?? stableId(`food|${content}|${nth}`)
    const entry = entries.get(id) ?? { id, eatenAt: new Date(`${r.day}T${HOUR[r.meal]}:00:00`).toISOString(), day: r.day, meal: r.meal, items: [] }
    entry.items.push({
      foodId: food?.id ?? null, name: food?.name ?? r.name, grams: grams?.grams ?? 0, quantity: r.quantity, unit: r.unit, nutrients,
      source: food?.source ?? 'Your spreadsheet', assumptions: grams ? [grams.why] : ['amount not weighed'],
    })
    entries.set(id, entry)
  }
  return { entries: [...entries.values()].sort((a, b) => a.eatenAt.localeCompare(b.eatenAt)), problems, lookedUp }
}
