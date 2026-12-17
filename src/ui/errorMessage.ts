// Turns any thrown value into one calm sentence for a lifter. Raw database or network messages never reach the screen.

const RULES: [RegExp, string][] = [
  [/failed to fetch|networkerror|load failed|network request failed|fetch failed|err_internet/i,
    "You're offline or the server can't be reached. Try again when you have signal."],
  [/timeout|timed out|aborted/i, 'That took too long. Please try again.'],
  [/jwt expired|invalid jwt|refresh token|not authenticated|auth session missing/i,
    'Your session has expired. Sign out and sign back in.'],
  [/invalid login credentials/i, 'That email and password don’t match. Check them and try again.'],
  [/user already registered|already been registered/i, 'An account with this email already exists. Sign in instead.'],
  [/email not confirmed/i, 'Please confirm your email first: open the link we sent you, then sign in.'],
  [/password should be|weak password|password is too short/i, 'Choose a longer password: at least 8 characters.'],
  [/rate limit|too many requests|over_email_send_rate_limit/i, 'Too many attempts. Wait a minute and try again.'],
  [/row-level security|permission denied|not allowed/i, "That change isn't allowed for your account."],
  [/duplicate key|already exists/i, "That's already saved."],
  [/payload too large|file too large|413/i, 'That file is too large.'],
]

// Messages that are clearly technical are replaced, not shown
const TECHNICAL = /pgrst|postgres|relation |column |syntax|violates|constraint|function |json|unexpected token|undefined|null value|\bsql\b|stack|typeerror|referenceerror/i

export function errorMessage(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
        ? err.message
        : ''
  for (const [pattern, friendly] of RULES) if (pattern.test(raw)) return friendly
  if (!raw || TECHNICAL.test(raw)) return 'Something went wrong. Please try again.'
  return raw // our own errors are already written for people
}
