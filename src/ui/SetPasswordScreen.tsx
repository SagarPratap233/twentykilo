import { useState, type FormEvent } from 'react'
import { updatePassword } from '../data/auth'
import { errorMessage } from './errorMessage'

// Opened from the reset-password email link
export function SetPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setError('Use at least 8 characters.')
    if (password !== confirm) return setError("The two passwords don't match.")
    setBusy(true)
    setError(null)
    try {
      await updatePassword(password)
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="screen auth">
      <div className="brand">
        <h1>Set a new password</h1>
        <p className="muted">Choose a new password for your TwentyKilo account.</p>
      </div>
      <form onSubmit={(e) => void submit(e)}>
        <label className="field">
          New password
          <input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <label className="field">
          Type it again
          <input type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
      </form>
    </main>
  )
}
