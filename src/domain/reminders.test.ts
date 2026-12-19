import { describe, expect, it } from 'vitest'
import { allowedEndpoint, MESSAGES } from '../../supabase/functions/send-reminders/messages.ts'
import { DEFAULT_QUIET, DEFAULT_REMINDERS, inQuietHours, withDefaults } from './reminders'

describe('reminders', () => {
  it('defaults are off, outside quiet hours, and each has a message', () => {
    for (const r of DEFAULT_REMINDERS) {
      expect(r.enabled).toBe(false)
      expect(inQuietHours(r.time, DEFAULT_QUIET)).toBe(false)
      expect(MESSAGES[r.kind]?.title).toBeTruthy()
    }
  })
  it('quiet hours work across midnight', () => {
    expect(['21:59', '22:00', '02:00', '06:59', '07:00'].map((t) => inQuietHours(t, DEFAULT_QUIET))).toEqual([false, true, true, true, false])
    expect(inQuietHours('13:30', { from: '13:00', to: '14:00' })).toBe(true)
    expect(inQuietHours('13:30', { from: '08:00', to: '08:00' })).toBe(false)
  })
  it('keeps what was saved and fills in the rest', () => {
    const mine = { kind: 'meal' as const, time: '20:00', days: [1], enabled: true }
    expect(withDefaults([mine])[0]).toBe(mine)
    expect(withDefaults([mine])).toHaveLength(3)
  })
  it('only ever contacts real push services', () => {
    expect(allowedEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(allowedEndpoint('https://web.push.apple.com/abc')).toBe(true)
    for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.test/x', 'https://fcm.googleapis.com.evil.test/x', 'https://169.254.169.254/', 'https://web.push.apple.com:8443/x', 'nonsense']) expect(allowedEndpoint(bad), bad).toBe(false)
  })
})
