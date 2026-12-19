// Called by pg_cron every 15 minutes. Sends the reminders that are due, then forgets phones that unsubscribed.
// Needs secrets: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT. Logs counts only.
import { createClient } from '@supabase/supabase-js'
import webpush from 'web-push'
import { allowedEndpoint, MESSAGES } from './messages.ts'

const env = (key: string) => Deno.env.get(key) ?? ''
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// Compares hashes, so the time taken says nothing about the secret
async function sameSecret(a: string, b: string): Promise<boolean> {
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const [x, y] = await Promise.all([digest(a), digest(b)])
  return x.reduce((diff, v, i) => diff | (v ^ y[i]!), 0) === 0
}

Deno.serve(async (req) => {
  const secret = env('CRON_SECRET')
  if (!secret || !(await sameSecret(req.headers.get('x-cron-secret') ?? '', secret))) return reply(401, { error: 'unauthorized' })
  if (!env('VAPID_PUBLIC_KEY') || !env('VAPID_PRIVATE_KEY')) return reply(500, { error: 'VAPID keys are not set' })
  webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'))

  const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const { data: due, error } = await supabase.rpc('claim_due_reminders')
  if (error) {
    console.error('send-reminders claim', error.message)
    return reply(500, { error: 'claim failed' })
  }
  const reminders = (due ?? []) as { user_id: string; kind: string }[]
  if (reminders.length === 0) return reply(200, { sent: 0 })

  const { data: subs, error: subsError } = await supabase
    .from('push_subscriptions').select('endpoint, user_id, p256dh, auth').in('user_id', [...new Set(reminders.map((r) => r.user_id))])
  if (subsError) {
    console.error('send-reminders subscriptions', subsError.message)
    return reply(500, { error: 'subscriptions failed' })
  }
  let sent = 0
  const gone = new Set<string>()
  const jobs = reminders.flatMap((r) => (subs ?? []).filter((s) => s.user_id === r.user_id && allowedEndpoint(s.endpoint)).map(async (s) => {
    const message = MESSAGES[r.kind]
    if (!message) return
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ ...message, tag: r.kind }), { TTL: 3600, timeout: 10_000 })
      sent++
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 0
      if (status === 404 || status === 410) gone.add(s.endpoint) // unsubscribed or app removed
      else console.error('send-reminders push', status)
    }
  }))
  await Promise.all(jobs)
  if (gone.size > 0) await supabase.from('push_subscriptions').delete().in('endpoint', [...gone])
  return reply(200, { due: reminders.length, sent, removed: gone.size })
})
