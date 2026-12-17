import { describe, expect, it } from 'vitest'
import { addDays, losingTooFast, smoothWeights, trendOn, weeklyRate } from './trend'

const days = (start: string, grams: number[]) => grams.map((g, i) => ({ date: addDays(start, i), grams: g }))

describe('smoothed weight', () => {
  it('moves much less than a 1 kg water swing', () => {
    const points = smoothWeights(days('2026-11-01', [80000, 80000, 80000, 80000, 81000, 80000]))
    const swing = points[4]!
    expect(swing.grams - 80000).toBe(1000)
    expect(swing.trendG - 80000).toBeLessThan(200)
  })
  it('starts at the first weigh-in', () => {
    expect(smoothWeights([{ date: '2026-11-01', grams: 75000 }])[0]!.trendG).toBe(75000)
  })
  it('handles gaps without inventing zero days', () => {
    const p = smoothWeights([{ date: '2026-11-01', grams: 80000 }, { date: '2026-11-11', grams: 78000 }])
    // Ten days of smoothing toward 78 kg: about 65% of the way, never toward zero
    expect(p[1]!.trendG).toBeGreaterThan(78000)
    expect(p[1]!.trendG).toBeLessThan(79000)
  })
  it('sorts entries by date', () => {
    const p = smoothWeights([{ date: '2026-11-03', grams: 79000 }, { date: '2026-11-01', grams: 80000 }])
    expect(p.map((x) => x.date)).toEqual(['2026-11-01', '2026-11-03'])
  })
})

describe('rate of change', () => {
  it('finds the weekly rate from the trend', () => {
    const p = smoothWeights(days('2026-10-01', Array.from({ length: 40 }, (_, i) => 80000 - i * 100))) // -0.7 kg/week
    expect(weeklyRate(p, addDays('2026-10-01', 39))).toBeCloseTo(-0.0089, 3)
    expect(trendOn(p, '2026-09-01')).toBeNull()
  })
  it('warns when losing more than 1% a week for two weeks', () => {
    const fast = smoothWeights(days('2026-10-01', Array.from({ length: 40 }, (_, i) => 80000 - i * 160))) // ~1.4%/week
    expect(losingTooFast(fast, addDays('2026-10-01', 39))).toBe(true)
    const steady = smoothWeights(days('2026-10-01', Array.from({ length: 40 }, (_, i) => 80000 - i * 60)))
    expect(losingTooFast(steady, addDays('2026-10-01', 39))).toBe(false)
  })
})
