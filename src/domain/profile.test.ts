import { describe, expect, it } from 'vitest'
import { ageOn, inviteProblem, latestConsents, normaliseInvite, signupDobProblem } from './profile'

const today = new Date(2026, 11, 17) // 17 Dec 2026, local time

describe('age gate', () => {
  it('counts whole years, birthday included', () => {
    expect(ageOn('2008-12-17', today)).toBe(18)
    expect(ageOn('2008-12-18', today)).toBe(17)
    expect(ageOn('2000-02-30', today)).toBeNull()
  })
  it('refuses under 18 and explains why', () => {
    expect(signupDobProblem('2008-12-18', today)).toMatch(/at least 18/)
    expect(signupDobProblem('2008-12-17', today)).toBeNull()
    expect(signupDobProblem('', today)).toMatch(/date of birth/)
    expect(signupDobProblem('2030-01-01', today)).toMatch(/future/)
  })
})

describe('invites', () => {
  it('accepts codes typed in any case or with spaces', () => {
    expect(normaliseInvite(' tk-ab cd ')).toBe('TK-ABCD')
  })
  it('explains each check result', () => {
    expect(inviteProblem('ok')).toBeNull()
    expect(inviteProblem('used')).toMatch(/already/)
    expect(inviteProblem('full')).toMatch(/full/)
    expect(inviteProblem('invalid')).toMatch(/valid/)
  })
})

describe('consent', () => {
  it('uses the latest decision for each kind; nothing recorded is no', () => {
    expect(
      latestConsents([
        { kind: 'ai', granted: true, textVersion: 'v2', createdAt: '2026-01-01T00:00:00Z' },
        { kind: 'ai', granted: false, textVersion: 'v2', createdAt: '2026-02-01T00:00:00Z' },
        { kind: 'account', granted: true, textVersion: 'v2', createdAt: '2026-01-01T00:00:00Z' },
      ]),
    ).toEqual({ account: true, health: false, ai: false })
  })
  it('asks again for AI when the yes was to wording that named only Anthropic', () => {
    const at = '2026-01-01T00:00:00Z'
    const rows = (textVersion: string) => (['account', 'health', 'ai'] as const).map((kind) => ({ kind, granted: true, textVersion, createdAt: at }))
    expect(latestConsents(rows('v1'))).toEqual({ account: true, health: true, ai: false })
    expect(latestConsents(rows('v2'))).toEqual({ account: true, health: true, ai: true })
  })
})
