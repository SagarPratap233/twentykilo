import { describe, it, expect } from 'vitest'
import { formatClock, restAfter, restFor, secondsLeft } from './restTimer'

describe('secondsLeft', () => {
  it('counts whole seconds remaining', () => expect(secondsLeft(10_000, 0)).toBe(10))
  it('rounds up so it never shows 0 while time is left', () => expect(secondsLeft(10_000, 9_001)).toBe(1))
  it('never goes negative', () => expect(secondsLeft(10_000, 20_000)).toBe(0))
})

describe('formatClock', () => {
  it('formats minutes and seconds', () => expect(formatClock(90)).toBe('1:30'))
  it('pads single-digit seconds', () => expect(formatClock(5)).toBe('0:05'))
})

describe('restAfter', () => {
  it('gives a short rest after a full set', () => expect(restAfter(90, true)).toBe(90))
  it('gives a longer rest after a missed set', () => expect(restAfter(90, false)).toBe(150))
  it('uses the extra time chosen in Settings', () => expect(restAfter(90, false, 30)).toBe(120))
})

describe('restFor', () => {
  it("uses the exercise's rest by default", () => expect(restFor(180, null)).toBe(180))
  it('uses a fixed rest from Settings when set', () => expect(restFor(180, 90)).toBe(90))
})
