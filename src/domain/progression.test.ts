
import { describe, it, expect } from 'vitest'
import { formatWeight, gramsFromInput, floorG } from './units'
import { nextState } from './progression'

const fiveByFive = {
    incrementG: 2500,
    targetSets: 5,
    targetReps: 5,
}

describe('nextState', () => {
    it('adds the increment after a fully successful session', () => {
        expect(
            nextState(
                { workingWeightG: 60000, failStreak: 0 },
                [5, 5, 5, 5, 5],
                fiveByFive
            )
        ).toEqual({ workingWeightG: 62500, failStreak: 0 })
    })

    it('keeps the weight and counts a failure when any set falls short', () => {
        expect(
            nextState(
                { workingWeightG: 60000, failStreak: 0 },
                [5, 5, 5, 4, 5],
                fiveByFive
            )
        ).toEqual({ workingWeightG: 60000, failStreak: 1 })
    })

    it('resets the fail streak after a success', () => {
        expect(
            nextState(
                { workingWeightG: 60000, failStreak: 2 },
                [5, 5, 5, 5, 5],
                fiveByFive
            )
        ).toEqual({ workingWeightG: 62500, failStreak: 0 })
    })

    it('treats missing sets as a failure', () => {
        expect(
            nextState(
                { workingWeightG: 60000, failStreak: 0 },
                [5, 5, 5],
                fiveByFive
            )
        ).toEqual({ workingWeightG: 60000, failStreak: 1 })
    })

    it('deloads to 90%, rounded down to the increment, on the 3rd failure in a row', () => {
        // `60000` * 0.9 = 54000 → round down to a multiple of 2500 → 52500
        expect(
            nextState(
                { workingWeightG: 60000, failStreak: 2 },
                [5, 5, 4, 3, 3],
                fiveByFive
            )
        ).toEqual({ workingWeightG: 52500, failStreak: 0 })
    })

    it('keeps a deload exact when 90% lands on a multiple of the increment', () => {
        // 25000 * 0.9 = 22500, already a multiple of 2500
        expect(
            nextState(
                { workingWeightG: 25000, failStreak: 2 },
                [3, 3, 3, 3, 3],
                fiveByFive
            )
        ).toEqual({ workingWeightG: 22500, failStreak: 0 })
    })

    it('never deloads below the empty bar', () => {
        expect(
            nextState(
                { workingWeightG: 20000, failStreak: 2 },
                [3, 3, 3, 3, 3],
                fiveByFive
            )
        ).toEqual({ workingWeightG: 20000, failStreak: 0 })
    })

    it('uses the 5 kg increment for a deadlift-style 1x5', () => {
        const deadlift = {
            incrementG: 5000,
            targetSets: 1,
            targetReps: 5,
        }

        expect(
            nextState(
                { workingWeightG: 80000, failStreak: 0 },
                [5],
                deadlift
            )
        ).toEqual({ workingWeightG: 85000, failStreak: 0 })
    })
    it('reject negative reps', () => {

        expect(() =>
            nextState(
                { workingWeightG: 80000, failStreak: 0 },

                [5, -1],
                fiveByFive
            )
        ).toThrow('reps')
    })
    it('rejects a weight that is not whole grams', () => {
        expect(() =>
            nextState({ workingWeightG: 60000.5, failStreak: 0 }, [5, 5, 5, 5, 5], fiveByFive),
        ).toThrow('weight')
    })

    it('rejects zero target sets', () => {
        const noSets = { incrementG: 2500, targetSets: 0, targetReps: 5 }
        expect(() =>
            nextState({ workingWeightG: 60000, failStreak: 0 }, [], noSets),
        ).toThrow('targetSets')
    })
})

describe('lb users', () => {
  it('a deload lands on a weight loadable in lb', () => {
    const start = gramsFromInput('135', 'lb')!
    const next = nextState({ workingWeightG: start, failStreak: 2 }, [5, 5, 3], {
      incrementG: gramsFromInput('5', 'lb')!, targetSets: 3, targetReps: 5, floorG: floorG('lb', 'barbell'), unit: 'lb', equipment: 'barbell',
    })
    expect(formatWeight(next.workingWeightG, 'lb')).toBe('120 lb') // 90% of 135 = 121.5 → 120
  })
  it('never deloads below a 45 lb bar', () => {
    const next = nextState({ workingWeightG: gramsFromInput('50', 'lb')!, failStreak: 2 }, [1], {
      incrementG: gramsFromInput('5', 'lb')!, targetSets: 1, targetReps: 5, floorG: floorG('lb', 'barbell'), unit: 'lb', equipment: 'barbell',
    })
    expect(formatWeight(next.workingWeightG, 'lb')).toBe('45 lb')
  })
})

describe('zero increment', () => {
  it('deloads to 90% instead of breaking', () => {
    const next = nextState({ workingWeightG: 50000, failStreak: 2 }, [1], { incrementG: 0, targetSets: 1, targetReps: 5, floorG: 0 })
    expect(next.workingWeightG).toBe(45000)
  })
})
