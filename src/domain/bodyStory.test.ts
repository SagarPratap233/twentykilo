import { describe as group, expect, it } from 'vitest'
import { emptyReport, type BodyReport } from './bca'
import { findings, spacedTests, stretches, toTests } from './bodyStory'
import { addDays } from './trend'

const report = (date: string, smmG: number, fatMassG: number) => ({ ...emptyReport(date), weightG: 75_000, smmG, fatMassG, bodyFatPct: (fatMassG / 75_000) * 100 }) as BodyReport
const workout = (date: string, weightG = 100_000) => ({ performedAt: `${date}T07:00:00Z`, sets: ['squat', 'bench'].map((exerciseKey) => ({ exerciseKey, kind: 'work', weightG, done: 5 })) })
const every = (from: string, to: string, step: number) => { const out: string[] = []; for (let d = addDays(from, 1); d <= to; d = addDays(d, step)) out.push(d); return out }
const kg = (g: number) => `${g / 1000} kg`

group('body, training and food together', () => {
  const tests = toTests([report('2026-05-01', 33_000, 15_000), report('2026-03-01', 32_000, 15_000), report('2026-04-01', 33_000, 14_000), report('2026-03-26', 32_900, 14_200), report('2026-06-01', 32_000, 15_500), report('2026-07-01', 33_000, 15_500), report('2026-08-01', 32_000, 15_500)])
  it('groups tests closer than three weeks, always keeping the newest', () => {
    expect(spacedTests(tests).map((t) => t.date)).toEqual(['2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01'])
  })
  const busy = [...every('2026-03-01', '2026-04-01', 2), ...every('2026-06-01', '2026-07-01', 2)].map((d) => workout(d))
  const quiet = [...every('2026-05-01', '2026-06-01', 10), ...every('2026-07-01', '2026-08-01', 10)].map((d) => workout(d))
  const food = every('2026-03-01', '2026-04-01', 1).map((day) => ({ day, kcal: 2400, proteinG: 150 }))
  const s = stretches(tests, [...busy, ...quiet], [...food, { day: '2026-04-10', kcal: 9000, proteinG: 1 }])
  it('puts workouts and food in the stretch they belong to', () => {
    expect(s[0]).toMatchObject({ muscleG: 1000, fatG: -1000, kcal: 2400, proteinG: 150, loggedDays: 31, workouts: 16, workoutsPerWeek: 3.6 })
    expect(s[1]).toMatchObject({ muscleG: 0, workouts: 0, kcal: null, loggedDays: 1 }) // one logged day is not an average
  })
  it('says what lines up, only with enough stretches to compare', () => {
    const all = findings(s, kg, (d) => d)
    expect(all.map((f) => f.title)).toContain('Training lines up with muscle')
    expect(all[0]!.title).toBe('Latest: muscle down, fat steady')
    expect(findings(s.slice(0, 2), kg, (d) => d).map((f) => f.title)).not.toContain('Training lines up with muscle')
    expect(findings([], kg, (d) => d)).toEqual([])
  })
  it('measures strength across lifts done at both ends', () => {
    const t = toTests([report('2026-03-01', 1, 10_000), report('2026-05-01', 1, 10_000)])
    expect(stretches(t, [workout('2026-02-20'), workout('2026-04-20', 110_000)], [])[0]!.strengthPct).toBe(10)
  })
})
