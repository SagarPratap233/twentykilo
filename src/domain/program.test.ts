import { describe, it, expect } from 'vitest'
import { formatKg, nextTapValue, nextWorkoutType, repsForSave, rulesFor, stateAfterSession } from './program'

describe('nextWorkoutType', () => {
  it('starts a new user on A', () => expect(nextWorkoutType(null)).toBe('A'))
  it('alternates A and B', () => {
    expect(nextWorkoutType('A')).toBe('B')
    expect(nextWorkoutType('B')).toBe('A')
  })
})

describe('nextTapValue', () => {
  it('first tap marks the full target', () => expect(nextTapValue(null, 5)).toBe(5))
  it('each further tap removes one rep', () => expect(nextTapValue(5, 5)).toBe(4))
  it('tapping at 0 clears the set', () => expect(nextTapValue(0, 5)).toBeNull())
})

describe('repsForSave', () => {
  it('counts unlogged sets as 0 reps', () => expect(repsForSave([5, null, 3])).toEqual([5, 0, 3]))
})

describe('formatKg', () => {
  it('shows grams as kg', () => expect(formatKg(62500)).toBe('62.5 kg'))
})

describe('rulesFor', () => {
  it('uses 1x5 and 5 kg jumps for the deadlift', () =>
    expect(rulesFor('deadlift')).toEqual({ incrementG: 5000, targetSets: 1, targetReps: 5 }))
})

describe('stateAfterSession', () => {
  it('keeps the fail streak when the planned weight was used', () => {
    expect(stateAfterSession({ workingWeightG: 60000, failStreak: 2 }, 60000, [4, 4, 4, 4, 4], 'squat'))
      .toEqual({ workingWeightG: 52500, failStreak: 0 })
  })
  it('starts a fresh streak when the weight was changed by hand', () => {
    expect(stateAfterSession({ workingWeightG: 60000, failStreak: 2 }, 55000, [4, 4, 4, 4, 4], 'squat'))
      .toEqual({ workingWeightG: 55000, failStreak: 1 })
  })
  it('works for a brand-new exercise with no saved state', () => {
    expect(stateAfterSession(undefined, 20000, [5, 5, 5, 5, 5], 'bench'))
      .toEqual({ workingWeightG: 22500, failStreak: 0 })
  })
})
