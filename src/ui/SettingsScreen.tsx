import { useState } from 'react'
import { signOut } from '../data/auth'
import { deleteMyData } from '../data/workouts'
import { clearDraft } from '../data/draft'
import { EXTRA_CHOICES_S, readPrefs, REST_CHOICES_S, writePrefs, type Prefs } from '../data/prefs'
import { formatClock } from '../domain/restTimer'
import { SelectRow, ToggleRow } from './kit'
import { errorMessage } from './errorMessage'

type Props = { email: string; userId: string }

export function SettingsScreen({ email, userId }: Props) {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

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
