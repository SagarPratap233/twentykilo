import { describe, expect, it } from 'vitest'
import { fillGap, frequentPortions, type Portion } from './gapFill'
import { lowerTarget, stalledLifts, weightPlateau } from './plateau'
import { lastWeek, observation, summarizeWeek } from './weekly'
import { addDays, smoothWeights } from './trend'
import type { EntryItem } from './nutrition'
import type { Program } from './programs'
import type { TargetRow } from './targets'

const today = '2026-12-21' // a Monday

describe('filling the protein gap', () => {
  const p = (name: string, kcal: number, proteinG: number, times = 3): Portion => ({ name, amount: '1 serving', kcal, proteinG, times })
  const foods = [p('Whey', 120, 24), p('Paneer', 320, 22), p('Eggs', 150, 12), p('Roti', 120, 3), p('Chicken', 240, 45, 1)]
  it('picks what fits the protein left inside the calories left', () => {
    expect(fillGap(foods, 36, 400).map((f) => f.name)).toEqual(['Whey', 'Eggs'])
    expect(fillGap(foods, 24, 130).map((f) => f.name)).toEqual(['Whey'])
  })
  it('offers nothing when nothing fits or nothing is needed', () => {
    expect(fillGap(foods, 36, 100)).toEqual([])
    expect(fillGap(foods, 5, 800)).toEqual([])
  })
  it('counts how often you eat something, using your latest portion', () => {
    const item = (name: string, quantity: number): EntryItem => ({ foodId: 1, name, grams: 30, quantity, unit: 'g', nutrients: { kcal: 100, proteinG: 20, carbsG: 0, fatG: 0, fibreG: 0 }, source: 'x', assumptions: [] })
    expect(frequentPortions([item('Whey', 35), item('whey', 30), item('Dal', 150)])[0]).toMatchObject({ name: 'Whey', amount: '35 g', times: 2 })
  })
})

describe('plateaus', () => {
  const program: Program = {
    id: 'p', name: 'P', goal: 'both', schedule: 'rotation', daysPerWeek: 3,
    workouts: [{ id: 'a', name: 'A', weekday: null, slots: [
      { id: 's1', exerciseId: 'squat', structure: { kind: 'topBackoff', topReps: 5, backoffSets: 1, backoffReps: 5, backoffPercent: 90 }, progression: { method: 'topSet', incrementG: 2500 }, restS: 180, warmup: true, startWeightG: 60000 },
      { id: 's2', exerciseId: 'db_curl', structure: { kind: 'repRange', sets: 1, minReps: 8, maxReps: 12 }, progression: { method: 'double', incrementG: 2000 }, restS: 90, warmup: false, startWeightG: 10000 },
    ] }],
  }
  const session = (n: number, top: number, back: number, curl: number) => ({
    performedAt: `2026-12-0${n}`,
    sets: [{ slotId: 's1', kind: 'top', target: 5, done: top }, { slotId: 's1', kind: 'backoff', target: 5, done: back }, { slotId: 's2', kind: 'work', target: 12, done: curl }],
  })
  it('needs three misses in a row, judged the way progression judges them', () => {
    expect(stalledLifts(program, [session(1, 4, 5, 9), session(2, 3, 5, 9), session(3, 4, 5, 9)]).map((s) => s.slotId)).toEqual(['s1'])
    expect(stalledLifts(program, [session(1, 4, 5, 7), session(2, 5, 2, 7), session(3, 4, 5, 7)]).map((s) => s.slotId)).toEqual(['s2'])
    expect(stalledLifts(program, [session(1, 4, 5, 9), session(2, 3, 5, 9)])).toEqual([])
  })
  it('flags a flat scale only on a cut', () => {
    const line = (perDay: number) => smoothWeights(Array.from({ length: 40 }, (_, i) => ({ date: addDays(today, i - 39), grams: 80_000 - i * perDay })))
    expect(weightPlateau(line(0), 'cut', today)).toBe(true)
    expect(weightPlateau(line(50), 'cut', today)).toBe(false)
    expect(weightPlateau(line(0), 'maintain', today)).toBe(false)
    expect(weightPlateau(line(0).slice(-10), 'cut', today)).toBe(false)
  })
  it('never lowers a target under the floor', () => {
    expect(lowerTarget({ kcal: 2000, carbsG: 200 }, 1700)).toEqual({ kcal: 1850, carbsG: 163 })
    expect(lowerTarget({ kcal: 1800, carbsG: 200 }, 1700)).toBeNull()
  })
})

describe('weekly summary', () => {
  it('covers the last full Monday to Sunday', () => {
    expect(lastWeek('2026-12-21')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(lastWeek('2026-12-20')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
  })
  it('adds up the week and leaves unknowns blank', () => {
    const t: TargetRow = { kcal: 2000, proteinG: 150, fatG: 60, carbsG: 200, effectiveFrom: '2026-01-01', method: 'calculated' }
    const intake = [['2026-12-13', 9000, 10], ['2026-12-14', 1900, 160], ['2026-12-15', 2100, 143], ['2026-12-16', 2000, 90]].map(([day, kcal, proteinG]) => ({ day, kcal, proteinG }) as never)
    const s = summarizeWeek({ weights: [], intake, targets: [t], workoutDays: ['2026-12-14', '2026-12-16', '2026-12-21'], planned: 3 }, today)
    expect(s).toMatchObject({ foodDays: 3, avgKcal: 2000, proteinDays: 2, workouts: 2, planned: 3, weightChangeG: null })
    expect(observation(s)).toMatch(/only a few days/)
  })
})
