// Smoothed body weight: an exponential moving average with about a 10-day window.
// Daily water and food swings barely move it; a real change shows within a week or two.
// Missing days are skipped (the average decays by the gap), never filled with zeros.

export type WeighIn = { date: string; grams: number } // date = YYYY-MM-DD
export type TrendPoint = { date: string; grams: number; trendG: number }

export const ALPHA_PER_DAY = 0.1 // ≈ 10-day window

const DAY_MS = 86_400_000
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS)

export function smoothWeights(entries: WeighIn[]): TrendPoint[] {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date))
  const out: TrendPoint[] = []
  let trend: number | null = null
  let lastDay = 0
  for (const e of sorted) {
    const day = dayNumber(e.date)
    if (trend === null) {
      trend = e.grams
    } else {
      // A gap of n days counts as n days of smoothing toward the new value
      const alpha = 1 - (1 - ALPHA_PER_DAY) ** Math.max(1, day - lastDay)
      trend = trend + alpha * (e.grams - trend)
    }
    lastDay = day
    out.push({ date: e.date, grams: e.grams, trendG: Math.round(trend) })
  }
  return out
}

// Trend weight on or just before a date (null if there is none)
export function trendOn(points: TrendPoint[], date: string): number | null {
  let found: number | null = null
  for (const p of points) if (p.date <= date) found = p.trendG
  return found
}

export function addDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10)
}

// Change per week as a fraction of body weight, over the last `weeks` weeks (negative = losing)
export function weeklyRate(points: TrendPoint[], today: string, weeks = 1): number | null {
  const now = trendOn(points, today)
  const then = trendOn(points, addDays(today, -7 * weeks))
  if (now === null || then === null || then === 0) return null
  return (now - then) / then / weeks
}

// Safety rail (Step 7): trend weight falling faster than 1% a week, two weeks running
export function losingTooFast(points: TrendPoint[], today: string): boolean {
  const thisWeek = weeklyRate(points, today)
  const lastWeek = weeklyRate(points, addDays(today, -7))
  return thisWeek !== null && lastWeek !== null && thisWeek < -0.01 && lastWeek < -0.01
}

// Today's date as YYYY-MM-DD in the phone's time zone
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
