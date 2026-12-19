// "40 g protein to go": which of the foods you already eat would fit best in what's left today
import type { EntryItem } from './nutrition'

export type Portion = { name: string; amount: string; kcal: number; proteinG: number; times: number }

// Your usual portion of each food (the most recent one), most often eaten first
export function frequentPortions(itemsNewestFirst: EntryItem[]): Portion[] {
  const byName = new Map<string, Portion>()
  for (const i of itemsNewestFirst) {
    const key = i.name.trim().toLowerCase()
    const seen = byName.get(key)
    if (seen) seen.times++
    else {
      const amount = i.unit === 'g' || i.unit === 'ml' ? `${Math.round(i.quantity)} ${i.unit}` : `${Math.round(i.quantity * 10) / 10} ${i.unit}`
      byName.set(key, { name: i.name, amount, kcal: i.nutrients.kcal, proteinG: i.nutrients.proteinG, times: 1 })
    }
  }
  return [...byName.values()].sort((a, b) => b.times - a.times)
}

const MIN_PROTEIN_G = 8 // below this a food doesn't help close the gap

// The 1–3 portions that come closest to the protein left without passing the calories left. Empty = nothing fits.
export function fillGap(portions: Portion[], proteinLeftG: number, kcalLeft: number): Portion[] {
  if (proteinLeftG < 10 || kcalLeft < 50) return []
  const pool = portions.filter((p) => p.proteinG >= MIN_PROTEIN_G && p.kcal <= kcalLeft && p.times >= 2).slice(0, 12)
  let best: { set: Portion[]; score: number } | null = null
  const consider = (set: Portion[]) => {
    const kcal = set.reduce((a, p) => a + p.kcal, 0)
    if (kcal > kcalLeft) return
    const protein = set.reduce((a, p) => a + p.proteinG, 0)
    // Grams of protein away from the gap, plus a small cost for each extra food
    const score = Math.abs(proteinLeftG - protein) + (set.length - 1) * 4
    if (!best || score < best.score) best = { set, score }
  }
  pool.forEach((a, i) => {
    consider([a])
    pool.slice(i + 1).forEach((b, j) => {
      consider([a, b])
      pool.slice(i + j + 2).forEach((c) => consider([a, b, c]))
    })
  })
  return (best as { set: Portion[] } | null)?.set ?? []
}
