// Per-phone preferences. They only change how the app behaves on this device, so they live in localStorage.
export type Prefs = {
  restTimer: boolean // show the rest countdown after each set
  warmup: boolean    // show the Warm-up tab during a workout
  keepAwake: boolean // stop the screen locking during a workout
  fixedRestS: number | null // one rest length for every exercise; null = each exercise's rest from the program
  extraAfterMissS: number // added to the rest after a missed set
}

export const REST_CHOICES_S = [60, 90, 120, 150, 180, 240, 300]
export const EXTRA_CHOICES_S = [0, 30, 60, 90, 120]

const KEY = 'twentykilo:prefs'
export const DEFAULT_PREFS: Prefs = { restTimer: true, warmup: true, keepAwake: true, fixedRestS: null, extraAfterMissS: 60 }

export function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_PREFS
    const saved = JSON.parse(raw) as Partial<Prefs>
    return {
      restTimer: typeof saved.restTimer === 'boolean' ? saved.restTimer : DEFAULT_PREFS.restTimer,
      warmup: typeof saved.warmup === 'boolean' ? saved.warmup : DEFAULT_PREFS.warmup,
      keepAwake: typeof saved.keepAwake === 'boolean' ? saved.keepAwake : DEFAULT_PREFS.keepAwake,
      // Only accept values the Settings screen offers, so a corrupted entry can't give a 0 s or 10 h rest
      fixedRestS: REST_CHOICES_S.includes(saved.fixedRestS as number) ? (saved.fixedRestS as number) : null,
      extraAfterMissS: EXTRA_CHOICES_S.includes(saved.extraAfterMissS as number) ? (saved.extraAfterMissS as number) : DEFAULT_PREFS.extraAfterMissS,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function writePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Storage blocked: the change still applies until the app is closed
  }
}
