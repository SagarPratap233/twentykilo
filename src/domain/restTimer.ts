export const EXTRA_REST_AFTER_MISS_S = 60 // a missed set needs a longer rest

export function restAfter(restS: number, hit: boolean, extraAfterMissS = EXTRA_REST_AFTER_MISS_S): number {
  return hit ? restS : restS + extraAfterMissS
}

// The rest to use: a fixed length chosen in Settings wins, otherwise the exercise's own rest from the program
export function restFor(slotRestS: number, fixedRestS: number | null): number {
  return fixedRestS ?? slotRestS
}

// Computed from the end time, so it stays correct after the app was paused or reopened
export function secondsLeft(endsAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000))
}

export function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
