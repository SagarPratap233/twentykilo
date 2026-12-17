import { BAR, PLATES, roundToLoadable, toGrams, inUnit, type WeightUnit } from './units'

// Plates for ONE side of the bar, biggest first, in the user's unit (kg or lb numbers).
// null = can't be loaded exactly with standard plates.
export function platesPerSide(totalG: number, unit: WeightUnit): number[] | null {
  // Work in hundredths so 1.25 kg and 2.5 lb plates add up without floating-point drift
  const total = Math.round(inUnit(totalG, unit) * 100)
  const bar = BAR[unit] * 100
  if (total < bar) return null
  let remaining = (total - bar) / 2
  if (!Number.isInteger(remaining)) return null
  const plates: number[] = []
  for (const plate of PLATES[unit]) {
    const p = Math.round(plate * 100)
    while (remaining >= p) {
      plates.push(plate)
      remaining -= p
    }
  }
  return remaining === 0 ? plates : null
}

export type WarmupSet = { weightG: number; reps: number }

// Empty bar twice, then about 40%, 60% and 80% of the work weight: gradual, never tiring
export function warmupSets(workG: number, unit: WeightUnit = 'kg'): WarmupSet[] {
  const barG = toGrams(BAR[unit], unit)
  if (workG <= barG) return []
  const sets: WarmupSet[] = [{ weightG: barG, reps: 5 }, { weightG: barG, reps: 5 }]
  const steps: [number, number][] = [[40, 5], [60, 3], [80, 2]]
  for (const [percent, reps] of steps) {
    const weightG = roundToLoadable((workG * percent) / 100, unit, 'barbell')
    const last = sets[sets.length - 1]
    if (last && weightG > last.weightG && weightG < workG) sets.push({ weightG, reps })
  }
  return sets
}
