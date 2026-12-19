// Who the user is (for later calculations) and what they agreed to. Pure: no network, no clock unless passed in.

export type Sex = 'male' | 'female'
export type Experience = 'new' | 'under_1y' | '1_3y' | '3y_plus'
export type Goal = 'cut' | 'recomp' | 'lean_bulk' | 'maintain'
export type ConsentKind = 'account' | 'health' | 'ai'

export type Profile = {
  sex: Sex | null
  dateOfBirth: string | null // YYYY-MM-DD
  heightMm: number | null
  experience: Experience | null
  goal: Goal | null
  goalWeightG: number | null
  onboardedAt: string | null
}

export const MIN_AGE_YEARS = 18

export const EXPERIENCE_LABELS: Record<Experience, string> = {
  new: 'New to lifting',
  under_1y: 'Under 1 year',
  '1_3y': '1–3 years',
  '3y_plus': '3+ years',
}

export const GOAL_LABELS: Record<Goal, string> = {
  cut: 'Lose fat',
  recomp: 'Recomp (lose fat, gain muscle)',
  lean_bulk: 'Lean bulk',
  maintain: 'Maintain',
}

// Bump the version whenever the wording changes; each stored consent records the version it agreed to
export const CONSENT_VERSION = 'v2'

// v1 of the AI consent named only Anthropic. Sending to Google needs a fresh yes, so older AI consents count as off.
// The ai-parse function enforces the same list.
export const AI_CONSENT_VERSIONS = ['v2']

export const CONSENT_TEXT: Record<ConsentKind, { title: string; body: string; required: boolean }> = {
  account: {
    title: 'Account and workout data',
    body: 'Store my email, programs and workouts so the app works and syncs between my devices.',
    required: true,
  },
  health: {
    title: 'Health data',
    body: 'Store my body weight, measurements, body-composition reports, food log and steps to calculate my targets and trends.',
    required: false,
  },
  ai: {
    title: 'AI reading (Google Gemini)',
    body: "Send meal photos, meals I type and files I choose to import to Google's Gemini API (or Anthropic's Claude API, if the app switches to it) so it can read them. We use Google's free service: Google may use what is sent to improve its products, and people at Google may read it. Nothing is sent unless I use an AI feature. Without this, I log by hand.",
    required: false,
  },
}

// Whole years between a YYYY-MM-DD birth date and `on`. Null for an invalid date.
export function ageOn(dateOfBirth: string, on: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const birth = new Date(Date.UTC(y, mo - 1, d))
  if (birth.getUTCFullYear() !== y || birth.getUTCMonth() !== mo - 1 || birth.getUTCDate() !== d) return null
  let age = on.getFullYear() - y
  if (on.getMonth() + 1 < mo || (on.getMonth() + 1 === mo && on.getDate() < d)) age--
  return age
}

// The same rule the database enforces at sign-up, checked first so the form can explain it
export function signupDobProblem(dateOfBirth: string, today: Date): string | null {
  if (!dateOfBirth) return 'Enter your date of birth.'
  const age = ageOn(dateOfBirth, today)
  if (age === null || age > 120) return 'Enter a real date of birth.'
  if (age < 0) return 'That date is in the future.'
  if (age < MIN_AGE_YEARS) return `You must be at least ${MIN_AGE_YEARS} to use TwentyKilo.`
  return null
}

// Invite codes are stored upper-case; people type them any way
export function normaliseInvite(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '')
}

export function invitePattern(code: string): boolean {
  return /^[A-Z0-9-]{6,32}$/.test(normaliseInvite(code))
}

// What check_invite() returned, in words
export function inviteProblem(status: string): string | null {
  switch (status) {
    case 'ok': return null
    case 'used': return 'That invite code has already been used.'
    case 'full': return 'TwentyKilo is full right now. Ask the person who invited you.'
    default: return "That invite code isn't valid. Check it and try again."
  }
}

export type Consents = Record<ConsentKind, boolean>

// Latest decision per kind wins; nothing recorded means no
export function latestConsents(rows: { kind: ConsentKind; granted: boolean; textVersion: string; createdAt: string }[]): Consents {
  const out: Consents = { account: false, health: false, ai: false }
  const seen = new Set<ConsentKind>()
  for (const r of [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (seen.has(r.kind)) continue
    seen.add(r.kind)
    out[r.kind] = r.granted && (r.kind !== 'ai' || AI_CONSENT_VERSIONS.includes(r.textVersion))
  }
  return out
}
