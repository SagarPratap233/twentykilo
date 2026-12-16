import type { Slot } from '../domain/programs'
import type { PlannedSet } from '../domain/sets'

export type DraftSlot = {
  slot: Slot              // snapshot, so a program edit mid-workout can't break the session
  workingWeightG: number
  planned: PlannedSet[]
  done: (number | null)[]
}

export type Session = {
  workoutId: string
  programId: string
  workoutIndex: number
  workoutName: string
  slots: DraftSlot[]
  notes: string
  restEndsAt: number | null
  startedAt: number
  warmupDone?: Record<string, boolean[]> // slot id → which warm-up sets were ticked off (not saved to history)
}

const DRAFT_KEY = 'twentykilo:draft:v2'
const OLD_DRAFT_KEY = 'twentykilo:draft'
const DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000 // an unfinished workout older than this is abandoned

// iOS can close the app in the background; the draft brings back a half-finished workout
export function readDraft(): Session | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const draft = JSON.parse(raw) as Session
    const valid = typeof draft.workoutId === 'string' && Array.isArray(draft.slots) && typeof draft.startedAt === 'number'
    if (!valid || Date.now() - draft.startedAt > DRAFT_MAX_AGE_MS) return null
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
    localStorage.removeItem(OLD_DRAFT_KEY)
  } catch {
    // Nothing to clean up
  }
}
