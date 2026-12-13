export const REST_AFTER_SUCCESS_S = 90
export const REST_AFTER_MISS_S = 180 // missed reps need a longer rest

export function restSecondsFor(reps: number, target: number): number {
  return reps >= target ? REST_AFTER_SUCCESS_S : REST_AFTER_MISS_S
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