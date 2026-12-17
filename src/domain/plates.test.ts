import { describe, it, expect } from 'vitest'
import { platesPerSide, warmupSets } from './plates'
import { formatWeight, gramsFromInput } from './units'

describe('platesPerSide (kg)', () => {
  it('60 kg = 20 kg per side', () => expect(platesPerSide(60000, 'kg')).toEqual([20]))
  it('62.5 kg = 20 + 1.25 per side', () => expect(platesPerSide(62500, 'kg')).toEqual([20, 1.25]))
  it('the empty bar needs no plates', () => expect(platesPerSide(20000, 'kg')).toEqual([]))
  it('less than the bar is impossible', () => expect(platesPerSide(10000, 'kg')).toBeNull())
  it('weights standard plates cannot make return null', () => expect(platesPerSide(61000, 'kg')).toBeNull())
})

describe('platesPerSide (lb)', () => {
  it('135 lb = one 45 per side', () => expect(platesPerSide(gramsFromInput('135', 'lb')!, 'lb')).toEqual([45]))
  it('190 lb = 45 + 25 + 2.5 per side', () => expect(platesPerSide(gramsFromInput('190', 'lb')!, 'lb')).toEqual([45, 25, 2.5]))
  it('the empty bar is 45 lb', () => expect(platesPerSide(gramsFromInput('45', 'lb')!, 'lb')).toEqual([]))
})

describe('warmupSets', () => {
  it('builds up gradually to a heavy set', () => {
    expect(warmupSets(100000, 'kg')).toEqual([
      { weightG: 20000, reps: 5 }, { weightG: 20000, reps: 5 },
      { weightG: 40000, reps: 5 }, { weightG: 60000, reps: 3 }, { weightG: 80000, reps: 2 },
    ])
  })
  it('skips steps that are lighter than the bar', () => {
    expect(warmupSets(30000, 'kg')).toEqual([
      { weightG: 20000, reps: 5 }, { weightG: 20000, reps: 5 }, { weightG: 25000, reps: 2 },
    ])
  })
  it('no warm-up for the empty bar', () => expect(warmupSets(20000, 'kg')).toEqual([]))
  it('uses a 45 lb bar and 5 lb steps in lb mode', () => {
    expect(warmupSets(gramsFromInput('225', 'lb')!, 'lb').map((w) => formatWeight(w.weightG, 'lb'))).toEqual([
      '45 lb', '45 lb', '90 lb', '135 lb', '180 lb',
    ])
  })
})
