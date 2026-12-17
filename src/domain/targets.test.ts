import { describe, expect, it } from 'vitest'
import { KCAL_FLOOR, macroKcal, manualWarning, suggestTargets, targetOn, type TargetInputs } from './targets'
import type { Goal, Sex } from './profile'

const base: TargetInputs = {
  sex: 'male', ageYears: 30, heightCm: 178, weightKg: 80, leanMassKg: null, bodyFatPct: null,
  activityFactor: 1.375, goal: 'cut', ratePerWeek: -0.005,
}

describe('target calculation', () => {
  it('can be reproduced on a calculator', () => {
    const s = suggestTargets(base)
    // Mifflin: 10×80 + 6.25×178 − 5×30 + 5 = 800 + 1112.5 − 150 + 5 = 1767.5
    expect(s.bmr).toBe(1768)
    // TDEE: 1767.5 × 1.375 = 2430.3
    expect(s.tdee).toBe(2430)
    // Deficit: 0.5% × 80 kg = 0.4 kg/week × 7700 / 7 = 440 → 2430.3 − 440 = 1990.3 → 1990
    expect(s.kcal).toBe(1990)
    // Protein 2.2 g/kg × 80 = 176; fat max(48, 25% × 1990 / 9 = 55.3) = 55; carbs (1990 − 704 − 495) / 4 = 197.75
    expect(s.proteinG).toBe(176)
    expect(s.fatG).toBe(55)
    expect(s.carbsG).toBe(198)
    expect(s.steps.map((x) => x.label)).toEqual(['BMR (Mifflin-St Jeor)', 'Daily energy use', 'Goal adjustment', 'Calories', 'Protein', 'Fat', 'Carbs'])
  })

  it('uses Katch-McArdle when lean mass is known', () => {
    const s = suggestTargets({ ...base, leanMassKg: 64, bodyFatPct: 20 })
    expect(s.bmr).toBe(Math.round(370 + 21.6 * 64)) // 1752
    expect(s.steps[0]!.label).toMatch(/Katch/)
  })

  it('bases protein on lean mass when body fat is high, and on BMI-25 weight when BMI is over 30', () => {
    expect(suggestTargets({ ...base, weightKg: 110, leanMassKg: 70, bodyFatPct: 36 }).proteinG).toBe(Math.round(70 * 2.6))
    const heavy = suggestTargets({ ...base, weightKg: 120 }) // BMI 37.9
    expect(heavy.proteinG).toBe(Math.round(25 * 1.78 ** 2 * 2.2))
  })

  it('macros add up to the calories (within rounding)', () => {
    for (const goal of ['cut', 'recomp', 'lean_bulk', 'maintain'] as Goal[]) {
      const s = suggestTargets({ ...base, goal, ratePerWeek: 0 })
      expect(Math.abs(macroKcal(s) - s.kcal)).toBeLessThan(10)
    }
  })
})

describe('safety rails', () => {
  it('never suggests below BMR or the 1,500 / 1,200 kcal floor, whatever the inputs', () => {
    for (const sex of ['male', 'female'] as Sex[]) {
      for (const weightKg of [40, 50, 70, 120, 180]) {
        for (const heightCm of [140, 160, 190]) {
          for (const ageYears of [18, 40, 80]) {
            for (const ratePerWeek of [-0.05, -0.01, -0.005, 0]) {
              const s = suggestTargets({ ...base, sex, weightKg, heightCm, ageYears, ratePerWeek, activityFactor: 1.2 })
              expect(s.kcal).toBeGreaterThanOrEqual(KCAL_FLOOR[sex])
              expect(s.kcal).toBeGreaterThanOrEqual(s.bmr)
              expect(s.carbsG).toBeGreaterThanOrEqual(0)
            }
          }
        }
      }
    }
  })

  it('caps the goal rate at 1% of body weight a week', () => {
    const s = suggestTargets({ ...base, ratePerWeek: -0.03 })
    expect(s.rateCapped).toBe(true)
    // 2430.3 − 880 = 1550 is under BMR 1767.5, so it is raised to BMR, rounded up to 10
    expect(s.kcal).toBe(1770)
  })

  it('an extreme cut for a small woman is raised to the floor, and says so', () => {
    const s = suggestTargets({ ...base, sex: 'female', weightKg: 45, heightCm: 150, ageYears: 60, ratePerWeek: -0.01, activityFactor: 1.2 })
    expect(s.raisedToFloor).toBe(true)
    expect(s.kcal).toBe(1200)
    expect(s.steps.find((x) => x.label === 'Calories')!.detail).toMatch(/safe minimum/)
  })

  it('warns before saving a manual target below the floor', () => {
    expect(manualWarning(1100, 'female', 1250)).toMatch(/1250 kcal/)
    expect(manualWarning(1400, 'male', 1700)).toMatch(/below the safe minimum/)
    expect(manualWarning(2000, 'male', 1700)).toBeNull()
  })
})

describe('target history', () => {
  it('past days use the target that applied then', () => {
    const rows = [
      { effectiveFrom: '2026-11-01', method: 'calculated' as const, kcal: 2200, proteinG: 160, fatG: 60, carbsG: 250 },
      { effectiveFrom: '2026-12-01', method: 'manual' as const, kcal: 2000, proteinG: 170, fatG: 55, carbsG: 210 },
    ]
    expect(targetOn(rows, '2026-11-15')?.kcal).toBe(2200)
    expect(targetOn(rows, '2026-12-05')?.kcal).toBe(2000)
    expect(targetOn(rows, '2026-10-01')).toBeNull()
  })
})

describe('formula sheet', () => {
  it('shows enough digits to redo every sum on a calculator', () => {
    const s = suggestTargets({ ...base, weightKg: 80.38, ageYears: 32 })
    // 10 × 80.38 + 6.25 × 178 − 5 × 32 + 5 = 1761.3 → 1761
    expect(s.steps[0]!.detail).toContain('10 × 80.38 kg')
    expect(s.bmr).toBe(1761)
    expect(s.steps.find((x) => x.label === 'Fat')!.detail).toMatch(/25% × \d+ kcal/)
  })
})
