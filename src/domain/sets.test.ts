import { describe, it, expect } from 'vitest'
import { addExtraSet, nextTapValue, percentOf, planSets, progressSlot, replanKeepingExtras, type PlannedSet, type SetStructure } from './sets'

const linear = { method: 'linear' as const, incrementG: 2500 }
const fiveByFive: SetStructure = { kind: 'straight', sets: 5, reps: 5 }

describe('percentOf rounds to the nearest loadable step', () => {
  it('105 kg at 90% → 95 kg', () => expect(percentOf(105000, 90, 2500)).toBe(95000))
  it('60 kg at 90% → 55 kg', () => expect(percentOf(60000, 90, 2500)).toBe(55000))
  it('57.5 kg at 90% → 52.5 kg', () => expect(percentOf(57500, 90, 2500)).toBe(52500))
  it('130 kg at 90% in 5 kg steps → 115 kg', () => expect(percentOf(130000, 90, 5000)).toBe(115000))
})

describe('planSets', () => {
  it('straight sets use one weight', () => {
    expect(planSets(fiveByFive, 60000, 2500).map((s) => [s.weightG, s.target])).toEqual(
      Array.from({ length: 5 }, () => [60000, 5]),
    )
  })
  it('ascending pyramid climbs to the working weight', () => {
    const s: SetStructure = { kind: 'ascending', sets: 4, topReps: 6, repStep: 2, stepPercent: 5 }
    expect(planSets(s, 100000, 2500).map((x) => [x.weightG, x.target])).toEqual([
      [85000, 12], [90000, 10], [95000, 8], [100000, 6],
    ])
  })
  it('reverse pyramid starts heaviest', () => {
    const s: SetStructure = { kind: 'reverse', sets: 3, topReps: 6, repStep: 2, stepPercent: 10 }
    expect(planSets(s, 100000, 2500).map((x) => [x.weightG, x.target])).toEqual([
      [100000, 6], [90000, 8], [80000, 10],
    ])
  })
  it('top set + back-offs', () => {
    const s: SetStructure = { kind: 'topBackoff', topReps: 5, backoffSets: 4, backoffReps: 5, backoffPercent: 90 }
    const sets = planSets(s, 105000, 2500)
    expect(sets[0]).toEqual({ kind: 'top', weightG: 105000, target: 5, minTarget: 5 })
    expect(sets.slice(1).every((x) => x.kind === 'backoff' && x.weightG === 95000)).toBe(true)
  })
  it('rep range counts the bottom of the range as a hit', () => {
    const s: SetStructure = { kind: 'repRange', sets: 3, minReps: 8, maxReps: 12 }
    expect(planSets(s, 20000, 2500)[0]).toEqual({ kind: 'work', weightG: 20000, target: 12, minTarget: 8 })
  })
  it('AMRAP marks only the last set', () => {
    const s: SetStructure = { kind: 'amrap', sets: 3, reps: 5 }
    expect(planSets(s, 60000, 2500).map((x) => x.kind)).toEqual(['work', 'work', 'amrap'])
  })
})

describe('progressSlot', () => {
  const plan = planSets(fiveByFive, 60000, 2500)
  it('linear: all sets hit → add weight', () => {
    expect(progressSlot(fiveByFive, linear, { workingWeightG: 60000, failStreak: 0 }, plan, [5, 5, 5, 5, 5], 20000))
      .toEqual({ workingWeightG: 62500, failStreak: 0 })
  })
  it('linear: one miss → same weight, one failure', () => {
    expect(progressSlot(fiveByFive, linear, { workingWeightG: 60000, failStreak: 0 }, plan, [5, 5, 4, 5, 5], 20000))
      .toEqual({ workingWeightG: 60000, failStreak: 1 })
  })
  it('top set decides even if back-offs fall short', () => {
    const s: SetStructure = { kind: 'topBackoff', topReps: 5, backoffSets: 3, backoffReps: 8, backoffPercent: 85 }
    const p = planSets(s, 100000, 2500)
    expect(progressSlot(s, { method: 'topSet', incrementG: 2500 }, { workingWeightG: 100000, failStreak: 0 }, p, [5, 6, 6, 5], 20000))
      .toEqual({ workingWeightG: 102500, failStreak: 0 })
  })
  it('double progression waits for the top of the range on every set', () => {
    const s: SetStructure = { kind: 'repRange', sets: 3, minReps: 8, maxReps: 12 }
    const p = planSets(s, 20000, 2500)
    const double = { method: 'double' as const, incrementG: 2500 }
    expect(progressSlot(s, double, { workingWeightG: 20000, failStreak: 0 }, p, [12, 12, 12], 0).workingWeightG).toBe(22500)
    expect(progressSlot(s, double, { workingWeightG: 20000, failStreak: 0 }, p, [12, 12, 10], 0).workingWeightG).toBe(20000)
  })
  it('dumbbells can deload below 20 kg', () => {
    const s: SetStructure = { kind: 'straight', sets: 3, reps: 10 }
    const p = planSets(s, 10000, 2000)
    expect(progressSlot(s, { method: 'linear', incrementG: 2000 }, { workingWeightG: 10000, failStreak: 2 }, p, [8, 8, 8], 0))
      .toEqual({ workingWeightG: 8000, failStreak: 0 })
  })
  it('manual never changes', () => {
    const state = { workingWeightG: 50000, failStreak: 0 }
    expect(progressSlot(fiveByFive, { method: 'manual', incrementG: 2500 }, state, plan, [5, 5, 5, 5, 5], 20000)).toBe(state)
  })
})

describe('nextTapValue', () => {
  const reps: PlannedSet = { kind: 'work', weightG: 0, target: 5, minTarget: 5 }
  const timed: PlannedSet = { kind: 'timed', weightG: 0, target: 60, minTarget: 60 }
  it('cycles reps down to 0 then clears', () => {
    expect(nextTapValue(null, reps)).toBe(5)
    expect(nextTapValue(5, reps)).toBe(4)
    expect(nextTapValue(0, reps)).toBeNull()
  })
  it('timed sets go done → missed → cleared', () => {
    expect(nextTapValue(null, timed)).toBe(60)
    expect(nextTapValue(60, timed)).toBe(0)
    expect(nextTapValue(0, timed)).toBeNull()
  })
})

describe('planSets floor', () => {
  it('never plans a back-off below the empty bar', () => {
    const s: SetStructure = { kind: 'topBackoff', topReps: 5, backoffSets: 3, backoffReps: 8, backoffPercent: 85 }
    expect(planSets(s, 20000, 2500, 20000).map((p) => p.weightG)).toEqual([20000, 20000, 20000, 20000])
    expect(planSets(s, 20000, 2500).map((p) => p.weightG)).toEqual([20000, 17500, 17500, 17500]) // no floor given
  })
})

describe('extra sets', () => {
  const s: SetStructure = { kind: 'straight', sets: 3, reps: 5 }
  const linear = { method: 'linear' as const, incrementG: 2500 }
  it('adds a copy of the last set, marked extra', () => {
    const planned = addExtraSet(planSets(s, 60000, 2500))
    expect(planned).toHaveLength(4)
    expect(planned[3]).toMatchObject({ weightG: 60000, target: 5, extra: true })
  })
  it('a missed extra set does not stop the weight going up', () => {
    const planned = addExtraSet(planSets(s, 60000, 2500))
    expect(progressSlot(s, linear, { workingWeightG: 60000, failStreak: 0 }, planned, [5, 5, 5, 2], 20000).workingWeightG).toBe(62500)
  })
  it('keeps extra sets when the weight changes', () => {
    const planned = replanKeepingExtras(s, addExtraSet(planSets(s, 60000, 2500)), 65000, 2500)
    expect(planned.map((p) => [p.weightG, p.extra ?? false])).toEqual([[65000, false], [65000, false], [65000, false], [65000, true]])
  })
})

describe('progression in lb', () => {
  it('a 2.5 kg increment becomes 5 lb, so the next weight is loadable', () => {
    const s: SetStructure = { kind: 'straight', sets: 1, reps: 5 }
    const start = 61235 // 135 lb
    const next = progressSlot(s, { method: 'linear', incrementG: 2500 }, { workingWeightG: start, failStreak: 0 }, planSets(s, start, 2268), [5], 20412, { unit: 'lb', equipment: 'barbell' })
    expect(Math.round((next.workingWeightG / 453.59237) * 2) / 2).toBe(140)
  })
})
