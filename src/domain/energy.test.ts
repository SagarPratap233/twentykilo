import { describe, expect, it } from 'vitest'
import { adaptiveProposal, estimateMaintenance, projectGoal, spreadFor, type DayIntake } from './energy'
import { addDays, type WeighIn } from './trend'
import type { TargetInputs, TargetRow } from './targets'

const today = '2026-12-19'
// n days ending yesterday: weight falling by `lossPerDay` grams, eating `kcal`
function logs(n: number, lossPerDay: number, kcal: number, startG = 80_000): { w: WeighIn[]; f: DayIntake[] } {
  const days = Array.from({ length: n }, (_, i) => addDays(today, i - n))
  return { w: days.map((date, i) => ({ date, grams: startG - i * lossPerDay })), f: days.map((day) => ({ day, kcal, proteinG: 150 })) }
}

describe('real maintenance', () => {
  it('is average intake minus the energy in the weight change', () => {
    const { w, f } = logs(28, 50, 2000) // 50 g a day = 385 kcal a day
    const e = estimateMaintenance(w, f, today)
    if (!e.ok) throw new Error('expected an estimate')
    expect([e.startG, e.endG, e.days]).toEqual([80_000, 78_650, 27])
    expect(e.maintenance).toBe(2385) // 2000 − (−1.35 × 7700 / 27)
    expect(e.ratePerWeekG).toBe(-350)
    expect(e.adherence).toBe(1)
  })
  it('needs 14 days: with 13 there is no estimate and no projection', () => {
    const { w, f } = logs(13, 50, 2000)
    const e = estimateMaintenance(w, f, today)
    expect(e).toEqual({ ok: false, foodDays: 13, weighIns: 13 })
    expect(projectGoal(e, 75_000, today)).toEqual({ state: 'not_enough_data' })
    const two = logs(14, 50, 2000)
    expect(estimateMaintenance(two.w, two.f, today).ok).toBe(true)
  })
  it('ignores today and half-logged days', () => {
    const { w, f } = logs(28, 0, 2400)
    const messy = [...f.map((d, i) => (i === 3 ? { ...d, kcal: 300 } : d)), { day: today, kcal: 900, proteinG: 20 }]
    const e = estimateMaintenance(w, messy, today)
    expect(e.ok && [e.maintenance, e.foodDays]).toEqual([2400, 27])
  })
})

describe('projection', () => {
  const { w, f } = logs(28, 50, 2000)
  const e = estimateMaintenance(w, f, today)
  it('gives best, likely and worst dates that can be redone by hand', () => {
    const p = projectGoal(e, 75_000, today)
    if (p.state !== 'dates') throw new Error(p.state)
    expect(p.spread).toBe(0.2)
    // 3.65 kg ÷ 0.35 kg a week = 10.4 weeks; ÷ 0.42 = 8.7; ÷ 0.28 = 13.0
    expect(p.weeks).toEqual({ best: 8.7, likely: 10.4, worst: 13 })
    expect(p.likely).toBe(addDays(today, 73))
    expect(p.best! < p.likely! && p.likely! < p.worst!).toBe(true)
  })
  it('widens when less food is logged', () => expect(spreadFor(0.5)).toBe(0.45))
  it('never invents a date when weight is going the other way, or holding', () => {
    expect(projectGoal(e, 85_000, today).state).toBe('not_heading_there')
    expect(projectGoal(e, 78_600, today).state).toBe('reached')
    const flat = logs(28, 0, 2400)
    expect(projectGoal(estimateMaintenance(flat.w, flat.f, today), 75_000, today).state).toBe('not_heading_there')
  })
})

describe('adaptive targets', () => {
  const inputs: TargetInputs = { sex: 'male', ageYears: 30, heightCm: 178, weightKg: 78, leanMassKg: null, bodyFatPct: null, activityFactor: 1.375, goal: 'cut', ratePerWeek: -0.005 }
  const target = (tdee: number): TargetRow => ({ kcal: 2000, proteinG: 170, fatG: 55, carbsG: 200, effectiveFrom: '2026-10-01', method: 'calculated', tdee })
  it('proposes only after two weeks of disagreeing by more than 150 kcal', () => {
    const { w, f } = logs(42, 50, 2000) // maintenance 2385
    expect(adaptiveProposal(w, f, target(2385 - 160), inputs, today)?.gap).toBe(160)
    expect(adaptiveProposal(w, f, target(2385 - 140), inputs, today)).toBeNull()
    const short = logs(20, 50, 2000)
    expect(adaptiveProposal(short.w, short.f, target(2000), inputs, today)).toBeNull()
  })
  it('uses the measured number and still respects the floor', () => {
    const { w, f } = logs(42, 0, 1700)
    const p = adaptiveProposal(w, f, target(2300), inputs, today)!
    expect(p.suggestion.tdee).toBe(1700)
    expect(p.suggestion.kcal).toBeGreaterThanOrEqual(p.suggestion.floor)
    expect(p.suggestion.steps[1]!.detail).toMatch(/your own/)
  })
})
