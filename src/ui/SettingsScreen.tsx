import { useState } from 'react'
import { signOut } from '../data/auth'
import { deleteMyData } from '../data/workouts'
import { clearDraft } from '../data/draft'
import { EXTRA_CHOICES_S, readPrefs, REST_CHOICES_S, writePrefs, type Prefs } from '../data/prefs'
import { formatClock } from '../domain/restTimer'
import { SelectRow, ToggleRow } from './kit'
import { useApp } from './appContext'
import { isInstalled, isIos, useInstallPrompt } from './useInstallPrompt'
import { errorMessage } from './errorMessage'

type Props = { email: string; userId: string }

export function SettingsScreen({ email, userId }: Props) {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const { canInstall, install } = useInstallPrompt()
  const app = useApp()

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

      <h2 className="section-title">Your data</h2>
      <ul className="list card-list">
        <li className="list-row">
          <button className="row-button danger-text" disabled={busy} onClick={() => void handleDelete()}>
            <span className="row-title grow">{busy ? 'Deleting…' : 'Delete all my data'}</span>
          </button>
        </li>
      </ul>
      {message && <p className="muted" role="status">{message}</p>}
      <p className="muted small-note">Only you can see your workouts. To remove your account completely, ask the app owner.</p>
    </>
  )
}
