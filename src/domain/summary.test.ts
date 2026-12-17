import { describe, expect, it } from 'vitest'
import { estimateDurationS, formatDuration, summarizeSets, upcomingWorkouts } from './summary'
import type { Program } from './programs'

const work = (weightG: number, reps: number | null) => ({ weightG, reps, timed: false })

describe('summarizeSets', () => {
  it('collapses identical sets', () => {
    expect(summarizeSets([1, 2, 3, 4, 5].map(() => work(72500, 5)))).toBe('5×5 72.5kg')
  })
  it('lists a top set and back-offs separately', () => {
    expect(summarizeSets([work(75000, 5), work(65000, 8), work(65000, 8), work(65000, 8)])).toBe('1×5 75kg, 3×8 65kg')
  })
  it('shows rep ranges and keeps a top set apart from same-weight back-offs', () => {
    expect(summarizeSets([1, 2, 3].map(() => ({ weightG: 20000, reps: 12, timed: false, label: '8–12' })))).toBe('3×8–12 20kg')
    const top = { weightG: 20000, reps: 5, timed: false, group: 'top' }
    const backoff = { weightG: 20000, reps: 8, timed: false, group: 'backoff' }
    expect(summarizeSets([top, backoff, backoff, backoff])).toBe('1×5 20kg, 3×8 20kg')
  })
  it('shows uneven reps and missing sets', () => {
    expect(summarizeSets([work(55000, 5), work(55000, 4), work(55000, null)])).toBe('5/4/– 55kg')
  })
  it('handles bodyweight, timed and skipped', () => {
    expect(summarizeSets([work(0, 12), work(0, 12)])).toBe('2×12 BW')
    expect(summarizeSets([1, 2, 3].map(() => ({ weightG: 0, reps: 60, timed: true })))).toBe('3×60s')
    expect(summarizeSets([work(20000, null), work(20000, null)])).toBe('Skipped')
  })
})

describe('duration', () => {
  it('adds sets, rests and changeovers', () => {
    // 5 sets: 5×45 work + 4×180 rest + 90 changeover + 300 warm-up = 1335 s
    expect(estimateDurationS([{ sets: 5, restS: 180, warmup: true }])).toBe(1335)
  })
  it('formats minutes and hours', () => {
    expect(formatDuration(1335)).toBe('22m')
    expect(formatDuration(3900)).toBe('1h 5m')
  })
})

const program = (schedule: Program['schedule'], weekdays: (number | null)[]): Program => ({
  id: 'p',
  name: 'P',
  goal: 'both',
  schedule,
  daysPerWeek: 3,
  workouts: weekdays.map((weekday, i) => ({ id: `w${i}`, name: `W${i}`, weekday, slots: [] })),
})

describe('upcomingWorkouts', () => {
  it('rotates in order without dates', () => {
    expect(upcomingWorkouts(program('rotation', [null, null, null]), 1, new Date(2026, 11, 16), 2)).toEqual([
      { index: 2, date: null },
      { index: 0, date: null },
    ])
  })
  it('gives real dates for weekday programs', () => {
    // Wed 16 Dec 2026; workouts on Mon(1), Wed(3), Fri(5); today is Wed
    const next = upcomingWorkouts(program('weekdays', [1, 3, 5]), 1, new Date(2026, 11, 16), 2)
    expect(next.map((u) => [u.index, u.date?.getDate()])).toEqual([[2, 18], [0, 21]])
  })
})

describe('summaries in lb', () => {
  it('shows pounds', () => {
    expect(summarizeSets([1, 2, 3].map(() => ({ weightG: 61235, reps: 5, timed: false })), 'lb')).toBe('3×5 135lb')
  })
})
