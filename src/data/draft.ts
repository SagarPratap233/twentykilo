import type { ExerciseKey, WorkoutType } from '../domain/program'

export type Entry = { weightG: number; taps: (number | null)[] }
export type Session = {
  workoutId: string
  type: WorkoutType
  entries: Partial<Record<ExerciseKey, Entry>>
  restEndsAt: number | null
  startedAt: number
}

const DRAFT_KEY = 'twentykilo:draft'
const DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000 // an unfinished workout older than this is abandoned

// iOS can close the app in the background; the draft brings back a half-finished workout
export function readDraft(): Session | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const draft = JSON.parse(raw) as Session
    if (typeof draft.workoutId !== 'string' || Date.now() - draft.startedAt > DRAFT_MAX_AGE_MS) return null
    return draft
  } catch {
    return null
  }
}

export function writeDraft(session: Session): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(session))
  } catch {
    // Storage blocked or full: the workout still works, it just won't survive an app restart
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY)
  } catch {
    // Nothing to clean up
  }
}
