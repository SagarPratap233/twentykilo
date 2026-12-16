import { describe, it, expect } from 'vitest'
import { formatKg, kg, platesPerSide, warmupSets } from './plates'

describe('platesPerSide', () => {
  it('60 kg = 20 kg per side', () => expect(platesPerSide(60000)).toEqual([20000]))
  it('62.5 kg = 20 + 1.25 per side', () => expect(platesPerSide(62500)).toEqual([20000, 1250]))
  it('the empty bar needs no plates', () => expect(platesPerSide(20000)).toEqual([]))
  it('less than the bar is impossible', () => expect(platesPerSide(10000)).toBeNull())
  it('weights standard plates cannot make return null', () => expect(platesPerSide(61000)).toBeNull())
})

describe('warmupSets', () => {
  it('builds up gradually to a heavy set', () => {
    expect(warmupSets(100000)).toEqual([
      { weightG: 20000, reps: 5 }, { weightG: 20000, reps: 5 },
      { weightG: 40000, reps: 5 }, { weightG: 60000, reps: 3 }, { weightG: 80000, reps: 2 },
    ])
  })
  it('skips steps that are lighter than the bar', () => {
    expect(warmupSets(30000)).toEqual([
      { weightG: 20000, reps: 5 }, { weightG: 20000, reps: 5 }, { weightG: 25000, reps: 2 },
    ])
  })
  it('no warm-up for the empty bar', () => expect(warmupSets(20000)).toEqual([]))
})

describe('kg', () => {
  it('shows whole and half kilos without trailing zeros', () => {
    expect(kg(27500)).toBe('27.5')
    expect(kg(20000)).toBe('20')
    expect(kg(1250)).toBe('1.25')
  })
  it('never shows more than 2 decimals', () => {
    expect(kg(32083)).toBe('32.08')
    expect(formatKg(32083)).toBe('32.08 kg')
  })
})
