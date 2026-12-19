import { supabase } from './supabase'
import { withDefaults, DEFAULT_QUIET, type Quiet, type Reminder, type ReminderKind } from '../domain/reminders'

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? ''

export async function loadReminders(): Promise<{ reminders: Reminder[]; quiet: Quiet }> {
  const [r, s] = await Promise.all([
    supabase.from('reminder_settings').select('kind, at_time, days, enabled'),
    supabase.from('user_settings').select('quiet_from, quiet_to').maybeSingle(),
  ])
  if (r.error) throw r.error
  if (s.error) throw s.error
  const rows = (r.data ?? []) as { kind: ReminderKind; at_time: string; days: number[]; enabled: boolean }[]
  const q = s.data as { quiet_from: string; quiet_to: string } | null
  return {
    reminders: withDefaults(rows.map((x) => ({ kind: x.kind, time: x.at_time.slice(0, 5), days: x.days, enabled: x.enabled }))),
    quiet: q ? { from: q.quiet_from.slice(0, 5), to: q.quiet_to.slice(0, 5) } : DEFAULT_QUIET,
  }
}

// Also records this phone's time zone, so 9 PM means 9 PM where you are
export async function saveQuiet(userId: string, q: Quiet): Promise<void> {
  const { error } = await supabase.from('user_settings').upsert({
    user_id: userId, quiet_from: q.from, quiet_to: q.to, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
  })
  if (error) throw error
}

export async function saveReminder(userId: string, r: Reminder): Promise<void> {
  // last_sent_on is cleared so a changed time can still go out today
  const { error } = await supabase.from('reminder_settings').upsert({ user_id: userId, kind: r.kind, at_time: r.time, days: r.days, enabled: r.enabled, last_sent_on: null })
  if (error) throw error
}

// ---- This phone ----

export type PushState = 'not_set_up' | 'unsupported' | 'blocked' | 'off' | 'on'

export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (!VAPID_PUBLIC_KEY) return 'not_set_up'
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'off'
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const s = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

// Call straight from a tap: phones only show the permission question then
export async function turnOnPush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return Notification.permission === 'denied' ? 'blocked' : 'off'
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return 'unsupported' // e.g. local development, where there is no service worker
  const ready = await navigator.serviceWorker.ready
  const sub = await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) })
  const keys = sub.toJSON().keys
  const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: sub.endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth })
  if (error) {
    await sub.unsubscribe()
    throw error
  }
  return 'on'
}

// Before signing out, so the next person on this phone doesn't get your reminders
export async function turnOffPush(): Promise<void> {
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
  const sub = await reg?.pushManager?.getSubscription()
  if (!sub) return
  await sub.unsubscribe()
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
}
