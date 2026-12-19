import { useEffect, useState } from 'react'
import { loadReminders, pushState, saveQuiet, saveReminder, turnOffPush, turnOnPush, type PushState } from '../data/reminders'
import { inQuietHours, REMINDER_LABELS, type Quiet, type Reminder } from '../domain/reminders'
import { ToggleRow } from './kit'
import { useApp } from './appContext'
import { isInstalled, isIos } from './useInstallPrompt'
import { errorMessage } from './errorMessage'

export function ReminderSettings() {
  const { userId, consents } = useApp()
  const [push, setPush] = useState<PushState | null>(null)
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [quiet, setQuiet] = useState<Quiet>({ from: '22:00', to: '07:00' })
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([pushState(), loadReminders()])
      .then(([p, r]) => { if (!cancelled) { setReminders(r.reminders); setQuiet(r.quiet); setPush(p) } })
      .catch(() => { /* the section stays hidden if reminders can't load */ })
    return () => { cancelled = true }
  }, [])

  if (push === null || push === 'not_set_up' || !consents.health) return null

  async function attempt(work: () => Promise<void>) {
    setMessage(null)
    try {
      await work()
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }
  const toggle = (on: boolean) => attempt(async () => {
    if (!on) {
      await turnOffPush()
      return setPush('off')
    }
    const next = await turnOnPush()
    if (next === 'on') await saveQuiet(userId, quiet) // also stores the time zone
    setPush(next)
    if (next === 'unsupported') setMessage("Reminders aren't available in this browser.")
  })
  const change = (r: Reminder) => attempt(async () => {
    if (!/^\d{2}:\d{2}$/.test(r.time)) return // the time box was cleared; wait for a real time
    const before = reminders
    setReminders(reminders.map((x) => (x.kind === r.kind ? r : x)))
    await saveReminder(userId, r).catch((err: unknown) => { setReminders(before); throw err })
  })
  const changeQuiet = (q: Quiet) => attempt(async () => {
    if (!q.from || !q.to) return
    setQuiet(q)
    await saveQuiet(userId, q)
  })

  return (
    <>
      <h2 className="section-title">Reminders</h2>
      {push === 'unsupported' ? (
        <p className="muted small-note">{isIos() && !isInstalled() ? 'On iPhone, reminders work once TwentyKilo is on your home screen: Share → Add to Home Screen, then open it from there.' : "This browser can't show reminders."}</p>
      ) : push === 'blocked' ? (
        <p className="muted small-note">Notifications are blocked for TwentyKilo. Allow them in your phone's settings, then come back.</p>
      ) : (
        <ul className="list card-list">
          <li><ToggleRow label="Reminders on this phone" hint="Your phone asks for permission first" checked={push === 'on'} onChange={(v) => void toggle(v)} /></li>
          {push === 'on' && (
            <>
              {reminders.map((r) => (
                <li key={r.kind}>
                  <ToggleRow label={REMINDER_LABELS[r.kind].label} hint={REMINDER_LABELS[r.kind].hint} checked={r.enabled} onChange={(enabled) => void change({ ...r, enabled })} />
                  {r.enabled && (
                    <div className="list-row">
                      <span className="row-hint grow">{inQuietHours(r.time, quiet) ? "This is in your quiet hours, so it won't be sent." : 'Time'}</span>
                      <input type="time" aria-label={`Time for ${REMINDER_LABELS[r.kind].label}`} value={r.time} onChange={(e) => void change({ ...r, time: e.target.value })} />
                    </div>
                  )}
                </li>
              ))}
              <li className="list-row">
                <span className="row-title grow">Quiet hours</span>
                <input type="time" aria-label="Quiet from" value={quiet.from} onChange={(e) => void changeQuiet({ ...quiet, from: e.target.value })} />
                <span className="muted">to</span>
                <input type="time" aria-label="Quiet until" value={quiet.to} onChange={(e) => void changeQuiet({ ...quiet, to: e.target.value })} />
              </li>
            </>
          )}
        </ul>
      )}
      {push === 'on' && <p className="muted small-note">Reminders arrive within about 15 minutes of the time you pick.</p>}
      {message && <p className="error">{message}</p>}
    </>
  )
}
