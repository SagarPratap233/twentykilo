import { useState } from 'react'
import { recordConsents } from '../data/account'
import { CONSENT_TEXT, type ConsentKind, type Consents } from '../domain/profile'
import { errorMessage } from './errorMessage'

type Props = { onDone: (consents: Consents) => void; onPrivacy: () => void; onSignOut: () => void }

const KINDS: ConsentKind[] = ['account', 'health', 'ai']

// Shown once before first use. Three separate choices, none ticked for you (DPDP Act: clear, specific consent).
export function ConsentScreen({ onDone, onPrivacy, onSignOut }: Props) {
  const [picked, setPicked] = useState<Consents>({ account: false, health: false, ai: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await recordConsents(picked)
      onDone(picked)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <>
      <h1>Before you start</h1>
      <p className="muted">Choose what TwentyKilo may do with your data. Each choice is separate, and you can change any of them later in Settings → Privacy.</p>
      <ul className="list card-list">
        {KINDS.map((kind) => (
          <li key={kind}>
            <label className="list-row consent-row">
              <input
                type="checkbox"
                className="tick"
                checked={picked[kind]}
                onChange={(e) => setPicked({ ...picked, [kind]: e.target.checked })}
              />
              <span className="grow">
                <span className="row-title">
                  {CONSENT_TEXT[kind].title} {CONSENT_TEXT[kind].required ? <span className="row-hint inline">(needed to use the app)</span> : <span className="row-hint inline">(optional)</span>}
                </span>
                <span className="row-hint">{CONSENT_TEXT[kind].body}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {!picked.health && <p className="muted small-note">Without health data you can still log workouts; weight, food and targets stay hidden.</p>}
      {!picked.ai && <p className="muted small-note">Without AI reading, AI buttons are hidden and you enter everything by hand.</p>}
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!picked.account || busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Continue'}
      </button>
      <button className="link" onClick={onPrivacy}>Read the privacy notice</button>
      <button className="link danger-text" onClick={onSignOut}>Don't agree? Sign out</button>
    </>
  )
}
