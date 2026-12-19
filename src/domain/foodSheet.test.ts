import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { buildDiary, diaryRows, readSheet, SHEET_HEADERS } from './foodSheet'
import { cleanTable } from './importMapping'

const today = '2026-12-19'
const roti = { id: 7, name: 'Roti', synonyms: [], source: 'Starter', kcal: 300, proteinG: 10, carbsG: 60, fatG: 2, fibreG: 5 }
const measures = [{ foodId: 7, unit: 'roti', grams: 40, mine: false }]
const read = (rows: unknown[][], headers = SHEET_HEADERS) => readSheet(cleanTable(headers, rows), today)!
const build = (rows: unknown[][], user = 'u1') => buildDiary(read(rows).rows, new Map([['roti', roti]]), measures, user)
const oats = ['2026-12-01', 'Breakfast', 'Oats', 1, 'bowl', 310, 13, 48, 7, 6]

describe('food diary spreadsheet', () => {
  it('reads rows, and works out calories for a known food', () => {
    const b = build([oats, ['2026-12-01', 'Lunch', 'Roti', 3, 'roti']])
    expect(b.entries.map((e) => [e.day, e.meal, e.items[0]!.nutrients.kcal])).toEqual([['2026-12-01', 'breakfast', 310], ['2026-12-01', 'lunch', 360]])
    expect(b.lookedUp).toBe(1)
  })
  it('explains rows it cannot use, by spreadsheet row number', () => {
    const r = read([['31/02/2026', 'Lunch', 'Dal', 1, 'katori', 100], ['2027-06-01', 'Lunch', 'Dal', 1, 'katori', 100], ['2026-12-01', 'Lunch', 'Dal', 1, 'katori', 99999]])
    expect(r.problems.map((p) => p.row)).toEqual([2, 3, 4])
    expect(build([['2026-12-01', 'Lunch', 'Mystery', 1, 'plate']]).problems[0]!.reason).toMatch(/add calories/)
  })
  it('adding the same file again gives the same ids; new rows are new; people never clash', () => {
    const ids = (rows: unknown[][], u?: string) => build(rows, u).entries.map((e) => e.id)
    expect(ids([oats])).toEqual(ids([oats]))
    expect(ids([oats, oats])).toHaveLength(2)
    expect(ids([['2026-11-30', 'Dinner', 'Dal', 1, 'katori', 150], oats])).toContain(ids([oats])[0])
    expect(ids([oats], 'u2')).not.toEqual(ids([oats]))
  })
  it('a downloaded diary reads back as the same entries', () => {
    const made = build([oats]).entries
    const two = [{ ...made[0]!, items: [...made[0]!.items, ...made[0]!.items] }]
    const back = buildDiary(read(diaryRows(two)).rows, new Map(), measures, 'u1').entries
    expect(back).toHaveLength(1)
    expect(back[0]).toMatchObject({ id: two[0]!.id, day: '2026-12-01', meal: 'breakfast' })
    expect(back[0]!.items).toHaveLength(2)
  })
  it('dates typed in Excel keep their day and month', () => {
    const sheet = XLSX.utils.aoa_to_sheet([SHEET_HEADERS, [{ t: 'n', v: 46054, z: 'm/d/yy' }, 'Lunch', 'Dal', 1, 'katori', 150]]) // 1 Feb 2026
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Food diary')
    const again = XLSX.read(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellDates: false, dateNF: 'yyyy-mm-dd' })
    const [h, ...rows] = XLSX.utils.sheet_to_json<unknown[]>(again.Sheets['Food diary']!, { header: 1, raw: false, defval: '' })
    expect(read(rows, (h as string[]).map(String)).rows[0]!.day).toBe('2026-02-01')
  })
  it("reads other apps' daily totals, and refuses files that aren't food", () => {
    const r = read([['12/01/2026', 'Dinner', '1,250', '60', '45']], ['Date', 'Meal', 'Calories', 'Fat (g)', 'Protein (g)'])
    expect(r.rows[0]).toMatchObject({ day: '2026-01-12', name: 'Dinner (imported)', nutrients: { kcal: 1250, proteinG: 45, fatG: 60 } })
    expect(readSheet(cleanTable(['Date', 'Exercise'], [['2026-01-01', 'Squat']]), today)).toBeNull()
  })
})
