import { describe, it, expect } from 'vitest'
import { estimatedMaxG, latestWorkingWeights, seriesByExercise, totalSeries } from './stats'

const workouts = [
  { performedAt: '2026-12-10T10:00:00+00:00', sets: [
    { exerciseKey: 'squat', kind: 'work', weightG: 100000, done: 5 },
    { exerciseKey: 'squat', kind: 'work', weightG: 100000, done: 3 },
    { exerciseKey: 'plank', kind: 'timed', weightG: 0, done: 60 },
  ] },
  { performedAt: '2026-12-12T10:00:00+00:00', sets: [
    { exerciseKey: 'squat', kind: 'top', weightG: 105000, done: 5 },
    { exerciseKey: 'squat', kind: 'backoff', weightG: 95000, done: 5 },
  ] },
]

describe('estimatedMaxG', () => {
  it('uses the Epley formula', () => expect(estimatedMaxG(100000, 5)).toBe(116667))
  it('one rep is the weight itself', () => expect(estimatedMaxG(100000, 1)).toBe(100000))
  it('zero reps is zero', () => expect(estimatedMaxG(100000, 0)).toBe(0))
})

describe('seriesByExercise', () => {
  it('takes the best set per workout, oldest first, ignoring timed sets', () => {
    const squat = seriesByExercise(workouts).get('squat')
    expect(squat?.map((p) => p.bestWeightG)).toEqual([100000, 105000])
    expect(seriesByExercise(workouts).has('plank')).toBe(false)
  })
})

describe('latestWorkingWeights', () => {
  it('uses the most recent session and ignores back-offs', () => {
    expect(latestWorkingWeights(workouts)).toEqual({ squat: 105000 })
  })
})

describe('totalSeries', () => {
  const pt = (date: string, bestWeightG: number) => ({ date, bestWeightG, bestReps: 5, estMaxG: bestWeightG })
  it('sums the latest of squat, bench and deadlift once all three exist', () => {
    const series = new Map([
      ['squat', [pt('2026-12-01', 60000), pt('2026-12-05', 65000)]],
      ['bench', [pt('2026-12-01', 40000)]],
      ['deadlift', [pt('2026-12-03', 80000)]],
    ])
    expect(totalSeries(series)).toEqual([
      { date: '2026-12-03', totalG: 180000 },
      { date: '2026-12-05', totalG: 185000 },
    ])
  })
})
