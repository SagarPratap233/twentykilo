// src/domain/progression.ts
import { incrementForUnit, inUnit, toGrams, type Equipment, type WeightUnit } from './units'

export type ExerciseState = {
    workingWeightG: number // current working weight, in whole grams
    failStreak: number     // failed sessions in a row at this weight
}

export type ProgressionRules = {
    incrementG: number
    targetSets: number
    targetReps: number
    floorG?: number // lightest loadable weight; defaults to the empty bar (dumbbells can go lower)
    unit?: WeightUnit // when set, a deload lands on a weight loadable in this unit (e.g. 5 lb steps)
    equipment?: Equipment
}

// Three failed sessions in a row means the weight is too heavy for now
const FAILS_BEFORE_DELOAD = 3
// You can't load less than the empty Olympic bar
const EMPTY_BAR_G = 20_000

export function nextState(
    state: ExerciseState,
    repsPerSet: number[],
    rules: ProgressionRules,
): ExerciseState {
    const { incrementG, targetSets, targetReps, floorG = EMPTY_BAR_G } = rules

    // A session counts only if every planned set was done and every set hit the target reps
    const success =
        repsPerSet.length >= targetSets &&
        repsPerSet.every((reps) => reps >= targetReps)

    if (repsPerSet.some((reps) => !Number.isInteger(reps) || reps < 0)) {
        throw new Error('reps must be whole numbers, 0 or more')
    }
    if (!Number.isInteger(state.workingWeightG)) {
        throw new Error('weight must be whole grams')
    }
    if (rules.targetSets <= 0) {
        throw new Error('targetSets must be at least 1')
    }
    if (success) {
        return { workingWeightG: state.workingWeightG + incrementG, failStreak: 0 }
    }

    const failStreak = state.failStreak + 1
    if (failStreak < FAILS_BEFORE_DELOAD) {
        // Not deloading yet: same weight next time, one more failure on record
        return { workingWeightG: state.workingWeightG, failStreak }
    }

    // Deloading always resets the streak, even when the bar floor kicks in
    return { workingWeightG: deload(state.workingWeightG, incrementG, floorG, rules.unit, rules.equipment ?? 'barbell'), failStreak: 0 }
}

function deload(weightG: number, incrementG: number, floorG: number, unit: WeightUnit | undefined, equipment: Equipment): number {
    // 90% using integers only (×9 then ÷10), so floating-point error can't skew it
    const ninetyPercent = Math.floor((weightG * 9) / 10)
    let loadable: number
    if (incrementG <= 0) {
        loadable = ninetyPercent // no increment (manual-ish slots): just take 90%
    } else if (unit) {
        // Round down in the user's unit, in steps they can load (5 lb, 2.5 kg…)
        const step = inUnit(incrementForUnit(incrementG, unit, equipment), unit)
        loadable = toGrams(Math.floor(inUnit(ninetyPercent, unit) / step + 1e-9) * step, unit)
    } else {
        // Round down to a weight you can actually load in increment-sized steps
        loadable = Math.floor(ninetyPercent / incrementG) * incrementG
    }
    // Never below the floor (the empty bar unless told otherwise)
    return Math.max(floorG, loadable)
}