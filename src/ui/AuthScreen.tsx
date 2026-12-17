import { useState, type FormEvent } from 'react'
import { requestPasswordReset, signIn, signUp } from '../data/auth'
import { checkInvite } from '../data/account'
import { inviteProblem, normaliseInvite, signupDobProblem } from '../domain/profile'
import { errorMessage } from './errorMessage'

export function AuthScreen() {
  const [mode, setMode] = useState<'signIn' | 'signUp' | 'reset'>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [invite, setInvite] = useState('')
  const [dob, setDob] = useState('')
  const [todayIso] = useState(() => new Date().toISOString().slice(0, 10))
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      if (mode === 'reset') {
        await requestPasswordReset(email.trim())
        // Same message whether or not the account exists, so the form can't be used to find accounts
        setInfo(`If ${email.trim()} has an account, a reset link is on its way. Open it on this phone.`)
        setMode('signIn')
      } else if (mode === 'signIn') {
        await signIn(email.trim(), password)
      } else {
        // Check what we can first: the server refuses these too, but can't say why
        const dobProblem = signupDobProblem(dob, new Date())
        if (dobProblem) throw new Error(dobProblem)
        const codeProblem = inviteProblem(await checkInvite(invite))
        if (codeProblem) throw new Error(codeProblem)
        const needsConfirm = await signUp(email.trim(), password, { inviteCode: normaliseInvite(invite), dateOfBirth: dob })
        if (!needsConfirm) return
        // Without this the button just stops spinning and nothing seems to happen
        setInfo(`Almost there: we sent a confirmation link to ${email.trim()}. Open it, then sign in here.`)
        setMode('signIn')
        setPassword('')
        setInvite('')
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false) // runs on success and on error, so the button never stays stuck
    }
  }

  return (
    <main className="screen auth">
      <div className="brand">
        <h1>Twenty<span className="brand-mark">Kilo</span></h1>
        <p className="muted">Log your lifts. Add weight when you earn it.</p>
      </div>
      <form onSubmit={handleSubmit}>
        <input
          type="email"
          aria-label="Email"
          autoComplete="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        {mode !== 'reset' && (<input
          type="password"
          aria-label="Password"
          autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
          placeholder="Password (8+ characters)"
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />)}
        {mode === 'signUp' && (
          <>
            <label className="field">
              Invite code
              <input
                type="text"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="From the person who invited you"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                required
              />
            </label>
            <label className="field">
              Date of birth
              <input type="date" value={dob} max={todayIso} onChange={(e) => setDob(e.target.value)} required />
              <span className="row-hint">You must be 18 or over. Used for your calorie targets.</span>
            </label>
          </>
        )}
        {info && <p className="notice">{info}</p>}
        {error && <p className="error">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'signIn' ? 'Sign in' : mode === 'reset' ? 'Email me a reset link' : 'Create account'}
        </button>
      </form>
      <button
        type="button"
        className="link"
        onClick={() => {
          setMode(mode === 'signIn' ? 'signUp' : 'signIn')
          setError(null)
          setInfo(null)
        }}
      >
        {mode === 'signIn' ? 'New here? Create an account' : 'Have an account? Sign in'}
      </button>
      {mode === 'signIn' && (
        <button type="button" className="link" onClick={() => { setMode('reset'); setError(null); setInfo(null) }}>
          Forgot password?
        </button>
      )}
    </main>
  )
}
