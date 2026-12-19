// Reminder settings: defaults, labels and the quiet-hours check the settings screen warns with.
// The same rules run in the database (claim_due_reminders), which decides what is actually sent.
export type ReminderKind = 'meal' | 'weigh_in' | 'measurements'
export type Reminder = { kind: ReminderKind; time: string; days: number[]; enabled: boolean } // time = HH:MM
export type Quiet = { from: string; to: string }

export const REMINDER_LABELS: Record<ReminderKind, { label: string; hint: string }> = {
  meal: { label: 'Log my meals', hint: 'Every day' },
  weigh_in: { label: 'Weigh in', hint: 'Every day, skipped if you already have' },
  measurements: { label: 'Tape measurements', hint: 'Sundays, skipped if done this week' },
}

export const DEFAULT_REMINDERS: Reminder[] = [
  { kind: 'meal', time: '21:00', days: [0, 1, 2, 3, 4, 5, 6], enabled: false },
  { kind: 'weigh_in', time: '07:30', days: [0, 1, 2, 3, 4, 5, 6], enabled: false },
  { kind: 'measurements', time: '09:00', days: [0], enabled: false },
]
export const DEFAULT_QUIET: Quiet = { from: '22:00', to: '07:00' }

export const withDefaults = (saved: Reminder[]): Reminder[] => DEFAULT_REMINDERS.map((d) => saved.find((s) => s.kind === d.kind) ?? d)

// Quiet hours can run past midnight (22:00–07:00). The same time twice means no quiet hours.
export function inQuietHours(time: string, q: Quiet): boolean {
  return q.from <= q.to ? time >= q.from && time < q.to : time >= q.from || time < q.to
}
