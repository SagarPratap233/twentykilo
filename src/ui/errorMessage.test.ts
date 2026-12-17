import { describe, expect, it } from 'vitest'
import { errorMessage } from './errorMessage'

describe('errorMessage', () => {
  it('explains network failures', () => {
    expect(errorMessage(new TypeError('Failed to fetch'))).toMatch(/offline/)
    expect(errorMessage(new TypeError('Load failed'))).toMatch(/offline/) // iOS Safari wording
  })
  it('never shows database internals', () => {
    expect(errorMessage({ message: 'new row violates row-level security policy for table "workouts"' })).toBe(
      "That change isn't allowed for your account.",
    )
    expect(errorMessage({ message: 'column "foo" does not exist' })).toBe('Something went wrong. Please try again.')
    expect(errorMessage(undefined)).toBe('Something went wrong. Please try again.')
  })
  it('keeps our own plain-English messages', () => {
    expect(errorMessage(new Error('Log at least one set first.'))).toBe('Log at least one set first.')
  })
  it('maps auth errors', () => {
    expect(errorMessage({ message: 'Invalid login credentials' })).toMatch(/don’t match/)
  })
  it('explains refused sign-ups and AI limits without codes', () => {
    expect(errorMessage({ message: 'Database error saving new user' })).toMatch(/invite code and date of birth/)
    expect(errorMessage(new Error('TK_SIGNUP_FULL: TwentyKilo is full right now.'))).toMatch(/full/)
    expect(errorMessage(new Error('TK_AI_LIMIT: meal_image'))).not.toMatch(/TK_/)
  })
})
