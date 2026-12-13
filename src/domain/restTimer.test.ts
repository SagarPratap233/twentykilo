import { describe, it, expect } from 'vitest'
import { formatClock, restSecondsFor, secondsLeft } from './restTimer'

describe('secondsLeft', () => {
  it('counts whole seconds remaining', () => expect(secondsLeft(10_000, 0)).toBe(10))
  it('rounds up so it never shows 0 while time is left', () => expect(secondsLeft(10_000, 9_001)).toBe(1))
  it('never goes negative', () => expect(secondsLeft(10_000, 20_000)).toBe(0))
})

describe('formatClock', () => {
  it('formats minutes and seconds', () => expect(formatClock(90)).toBe('1:30'))
  it('pads single-digit seconds', () => expect(formatClock(5)).toBe('0:05'))
})

describe('restSecondsFor', () => {
  it('gives a short rest after a full set', () => expect(restSecondsFor(5, 5)).toBe(90))
  it('gives a longer rest after a missed set', () => expect(restSecondsFor(3, 5)).toBe(180))
})
