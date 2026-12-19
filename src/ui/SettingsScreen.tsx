import { useEffect, useState } from 'react'
import { loadDayStartHour, saveDayStartHour } from '../data/food'
import { signOut } from '../data/auth'
import { deleteMyData } from '../data/workouts'
import { clearDraft } from '../data/draft'
import { deleteMyAccount, exportMyData, recordConsents, saveProfile } from '../data/account'
import { CONSENT_TEXT, EXPERIENCE_LABELS, GOAL_LABELS, type ConsentKind, type Experience, type Goal, type Profile, type Sex } from '../domain/profile'
import { formatHeight } from '../domain/units'
import { HeightField } from './fields'
import { FeedbackForm } from './FeedbackForm'
import { ReminderSettings } from './ReminderSettings'
import { turnOffPush } from '../data/reminders'
import { APP_VERSION } from '../data/feedback'
import { EXTRA_CHOICES_S, readPrefs, REST_CHOICES_S, writePrefs, type Prefs } from '../data/prefs'
import { formatClock } from '../domain/restTimer'
import { Chevron, SelectRow, ToggleRow } from './kit'
import { useApp } from './appContext'
import { isInstalled, isIos, useInstallPrompt } from './useInstallPrompt'
import { errorMessage } from './errorMessage'

export function SettingsScreen() {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const { canInstall, install } = useInstallPrompt()
  const app = useApp()
  const { email, userId } = app
  const [editHeight, setEditHeight] = useState(false)
  const [dayStart, setDayStart] = useState<number | null>(null)

  useEffect(() => {
    if (!app.consents.health) return
    let cancelled = false
    void loadDayStartHour().then((h) => { if (!cancelled) setDayStart(h) })
    return () => { cancelled = true }
  }, [app.consents.health])
  const [confirmText, setConfirmText] = useState<string | null>(null) // typing DELETE to remove the account

  async function changeProfile(update: Partial<Profile>) {
    setMessage(null)
    try {
      await saveProfile(userId, update)
      app.setProfile({ ...app.profile, ...update })
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }

  async function changeConsent(kind: ConsentKind, granted: boolean) {
    setMessage(null)
    try {
      await recordConsents({ [kind]: granted })
      app.setConsents({ ...app.consents, [kind]: granted })
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }

  async function handleDownload() {
    setBusy(true)
    setMessage(null)
    try {
      const json = await exportMyData(email)
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `twentykilo-data-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setMessage('Your data was downloaded as a JSON file.')
    } catch (err) {
      setMessage(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteAccount() {
    if (confirmText?.trim().toUpperCase() !== 'DELETE') return
    setBusy(true)
    setMessage(null)
    try {
      await turnOffPush().catch(() => undefined)
      await deleteMyAccount(userId) // signs out; the app returns to the sign-in screen
      // Only after it worked: the sign-in itself is in this storage, and deleting needs it
      try { localStorage.clear() } catch { /* nothing stored */ }
    } catch (err) {
      setMessage(errorMessage(err))
      setBusy(false)
    }
  }

  async function changeUnits(next: Parameters<typeof app.setUnits>[0]) {
    setMessage(null)
    try {
      await app.setUnits(next)
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }
  const [installed] = useState(isInstalled)

  function change(update: Partial<Prefs>) {
    const next = { ...prefs, ...update }
    setPrefs(next)
    writePrefs(next)
  }

  async function handleSignOut() {
    clearDraft() // the next person on this phone shouldn't see your unfinished workout
    try {
      await turnOffPush().catch(() => undefined)
      await signOut()
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }

  async function handleDelete() {
    if (!window.confirm('Delete all your workouts, programs and progress? This cannot be undone.')) return
    setBusy(true)
    setMessage(null)
    try {
      await deleteMyData(userId)
      clearDraft()
      setMessage('All your workouts, programs and progress were deleted.')
    } catch (err) {
      setMessage(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h1>Settings</h1>

      <h2 className="section-title">Account</h2>
      <ul className="list card-list">
        <li className="list-row">
          <span className="row-title grow">Signed in as</span>
          <span className="row-value truncate">{email}</span>
        </li>
        <li className="list-row">
          <button className="row-button" onClick={() => void handleSignOut()}>
            <span className="row-title grow">Sign out</span>
          </button>
        </li>
      </ul>

      <h2 className="section-title">Profile</h2>
      <ul className="list card-list">
        <li>
          <SelectRow<string>
            label="Sex"
            hint="Used in calorie formulas"
            value={app.profile.sex ?? ''}
            options={[{ value: '', label: 'Not set' }, { value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]}
            onChange={(v) => void changeProfile({ sex: (v || null) as Sex | null })}
          />
        </li>
        <li className="list-row stacked">
          <button className="row-button" onClick={() => setEditHeight(!editHeight)} aria-expanded={editHeight}>
            <span className="row-title grow">Height</span>
            <span className="row-value">{app.profile.heightMm ? formatHeight(app.profile.heightMm, app.heightUnit) : 'Not set'}</span>
          </button>
          {editHeight && (
            <HeightField key={app.heightUnit} mm={app.profile.heightMm} unit={app.heightUnit} onChange={(heightMm) => { if (heightMm) void changeProfile({ heightMm }) }} />
          )}
        </li>
        <li>
          <SelectRow<string>
            label="Experience"
            value={app.profile.experience ?? ''}
            options={[{ value: '', label: 'Not set' }, ...(Object.keys(EXPERIENCE_LABELS) as Experience[]).map((k) => ({ value: k, label: EXPERIENCE_LABELS[k] }))]}
            onChange={(v) => void changeProfile({ experience: (v || null) as Experience | null })}
          />
        </li>
        <li>
          <SelectRow<string>
            label="Goal"
            value={app.profile.goal ?? ''}
            options={[{ value: '', label: 'Not set' }, ...(Object.keys(GOAL_LABELS) as Goal[]).map((k) => ({ value: k, label: GOAL_LABELS[k] }))]}
            onChange={(v) => void changeProfile({ goal: (v || null) as Goal | null })}
          />
        </li>
      </ul>

      <h2 className="section-title">Units</h2>
      <ul className="list card-list">
        <li>
          <SelectRow
            label="Weight"
            hint="Your history stays as logged; new weights round to plates in this unit"
            value={app.weightUnit}
            options={[{ value: 'kg', label: 'Kilograms (kg)' }, { value: 'lb', label: 'Pounds (lb)' }]}
            onChange={(weightUnit) => void changeUnits({ weightUnit })}
          />
        </li>
        <li>
          <SelectRow
            label="Height"
            value={app.heightUnit}
            options={[{ value: 'cm', label: 'Centimetres' }, { value: 'ftin', label: 'Feet and inches' }]}
            onChange={(heightUnit) => void changeUnits({ heightUnit })}
          />
        </li>
      </ul>
      <p className="muted small-note">Saved to your account, so every device uses the same units.</p>

      {app.consents.health && dayStart !== null && (
        <>
          <h2 className="section-title">Food</h2>
          <ul className="list card-list">
            <li>
              <SelectRow
                label="My food day starts at"
                hint="Late-night snacks before this count toward the day before"
                value={dayStart}
                options={[0, 1, 2, 3, 4, 5, 6].map((h) => ({ value: h, label: h === 0 ? 'Midnight' : `${h} AM` }))}
                onChange={(h) => { setDayStart(h); void saveDayStartHour(userId, h).catch((err: unknown) => setMessage(errorMessage(err))) }}
              />
            </li>
            <li className="list-row">
              <button className="row-button" onClick={() => app.open('goal')}>
                <span className="row-title grow">Calorie and protein targets</span>
                <Chevron />
              </button>
            </li>
          </ul>
        </>
      )}

      <h2 className="section-title">Rest timer</h2>
      <ul className="list card-list">
        <li><ToggleRow label="Rest timer" hint="Counts down after each set" checked={prefs.restTimer} onChange={(restTimer) => change({ restTimer })} /></li>
        {prefs.restTimer && (
          <>
            <li>
              <SelectRow
                label="Rest between sets"
                hint={prefs.fixedRestS === null ? 'Each exercise uses its own rest from the program' : 'The same rest for every exercise'}
                value={prefs.fixedRestS ?? 0}
                options={[{ value: 0, label: 'Per exercise' }, ...REST_CHOICES_S.map((s) => ({ value: s, label: formatClock(s) }))]}
                onChange={(v) => change({ fixedRestS: v === 0 ? null : v })}
              />
            </li>
            <li>
              <SelectRow
                label="Extra rest after a missed set"
                hint="Failing a set needs more recovery"
                value={prefs.extraAfterMissS}
                options={EXTRA_CHOICES_S.map((s) => ({ value: s, label: s === 0 ? 'None' : `+${formatClock(s)}` }))}
                onChange={(extraAfterMissS) => change({ extraAfterMissS })}
              />
            </li>
          </>
        )}
      </ul>

      <h2 className="section-title">During a workout</h2>
      <ul className="list card-list">
        <li><ToggleRow label="Warm-up sets" hint="Shows the Warm-up tab for barbell lifts" checked={prefs.warmup} onChange={(warmup) => change({ warmup })} /></li>
        <li><ToggleRow label="Keep screen on" hint="Stops your phone locking mid-workout" checked={prefs.keepAwake} onChange={(keepAwake) => change({ keepAwake })} /></li>
      </ul>
      <p className="muted small-note">These settings are saved on this phone.</p>

      <ReminderSettings />

      {!installed && (canInstall || isIos()) && (
        <>
          <h2 className="section-title">Install</h2>
          <ul className="list card-list">
            <li className="list-row">
              {canInstall ? (
                <button className="row-button" onClick={() => void install()}>
                  <span className="grow">
                    <span className="row-title">Install TwentyKilo</span>
                    <span className="row-hint">Adds it to your home screen; opens full screen like an app</span>
                  </span>
                </button>
              ) : (
                <span className="grow">
                  <span className="row-title">Add to your home screen</span>
                  <span className="row-hint">In Safari, tap the Share button, then “Add to Home Screen”. The rest timer and keep-screen-on work best from there.</span>
                </span>
              )}
            </li>
          </ul>
        </>
      )}

      <h2 className="section-title">Privacy</h2>
      <ul className="list card-list">
        {(['health', 'ai'] as const).map((kind) => (
          <li key={kind}>
            <ToggleRow label={CONSENT_TEXT[kind].title} hint={CONSENT_TEXT[kind].body} checked={app.consents[kind]} onChange={(v) => void changeConsent(kind, v)} />
          </li>
        ))}
        <li className="list-row">
          <button className="row-button" onClick={() => app.open('privacy')}>
            <span className="row-title grow">Privacy notice</span>
            <Chevron />
          </button>
        </li>
      </ul>
      <p className="muted small-note">Turning one off stops it straight away. Data you already logged stays until you delete it.</p>

      <h2 className="section-title">Your data</h2>
      <ul className="list card-list">
        <li className="list-row">
          <button className="row-button" onClick={() => app.open('import')}>
            <span className="grow">
              <span className="row-title">Import workout history</span>
              <span className="row-hint">From StrongLifts, Strong, Hevy or a spreadsheet</span>
            </span>
            <Chevron />
          </button>
        </li>
        <li className="list-row">
          <button className="row-button" disabled={busy} onClick={() => void handleDownload()}>
            <span className="grow">
              <span className="row-title">Download my data</span>
              <span className="row-hint">Everything you have stored, as one JSON file</span>
            </span>
          </button>
        </li>
        <li className="list-row">
          <button className="row-button danger-text" disabled={busy} onClick={() => void handleDelete()}>
            <span className="row-title grow">Delete my workouts and programs</span>
          </button>
        </li>
        <li className="list-row stacked">
          <button className="row-button danger-text" disabled={busy} onClick={() => setConfirmText(confirmText === null ? '' : null)}>
            <span className="row-title grow">Delete my account</span>
          </button>
          {confirmText !== null && (
            <div className="detail">
              <p className="muted">This removes your account and every bit of your data, now and for good. Type DELETE to confirm.</p>
              <input type="text" autoCapitalize="characters" autoComplete="off" aria-label="Type DELETE to confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
              <button className="danger" disabled={busy || confirmText.trim().toUpperCase() !== 'DELETE'} onClick={() => void handleDeleteAccount()}>
                {busy ? 'Deleting…' : 'Delete my account forever'}
              </button>
            </div>
          )}
        </li>
      </ul>
      {message && <p className="muted" role="status">{message}</p>}
      <FeedbackForm route="settings" />
      <p className="muted center small-note">TwentyKilo {APP_VERSION}</p>
    </>
  )
}
