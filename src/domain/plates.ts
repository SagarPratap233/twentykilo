export const BAR_G = 20_000
const PLATES_G = [25_000, 20_000, 15_000, 10_000, 5_000, 2_500, 1_250]

// Grams as kilograms for display: at most 2 decimals, no trailing zeros (27500 → "27.5", 32083 → "32.08")
export function kg(g: number): string {
  return `${Math.round(g / 10) / 100}`
}

export function formatKg(g: number): string {
  return `${kg(g)} kg`
}

// Plates for ONE side of the bar, biggest first. null = can't be loaded exactly with standard plates.
export function platesPerSide(totalG: number, barG = BAR_G): number[] | null {
  if (!Number.isInteger(totalG) || totalG < barG) return null
  let remaining = (totalG - barG) / 2
  const plates: number[] = []
  for (const plate of PLATES_G) {
    while (remaining >= plate) {
      plates.push(plate)
      remaining -= plate
    }
  }
  return remaining === 0 ? plates : null
}

export type WarmupSet = { weightG: number; reps: number }

// Empty bar twice, then about 40%, 60% and 80% of the work weight: gradual, never tiring
export function warmupSets(workG: number, barG = BAR_G, stepG = 2_500): WarmupSet[] {
  if (workG <= barG) return []
  const sets: WarmupSet[] = [{ weightG: barG, reps: 5 }, { weightG: barG, reps: 5 }]
  const steps: [number, number][] = [[40, 5], [60, 3], [80, 2]]
  for (const [percent, reps] of steps) {
    const weightG = Math.round((workG * percent) / 100 / stepG) * stepG
    const last = sets[sets.length - 1]
    if (last && weightG > last.weightG && weightG < workG) sets.push({ weightG, reps })
  }
  return sets
}
