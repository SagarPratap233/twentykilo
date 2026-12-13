import { useState } from 'react'
import { signOut } from '../data/auth'
import { deleteMyData } from '../data/workouts'
import { clearDraft } from '../data/draft'
import { errorMessage } from './errorMessage'

type Props = { email: string; userId: string }

export function SettingsScreen({ email, userId }: Props) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function handleSignOut() {
    clearDraft() // the next person on this phone shouldn't see your unfinished workout
    try {
      await signOut()
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }

  async function handleDelete() {
    if (!window.confirm('Delete all your workouts and progress? This cannot be undone.')) return
    setBusy(true)
    setMessage(null)
    try {
      await deleteMyData(userId)
      clearDraft()
      setMessage('All your workout data was deleted.')
    } catch (err) {
      setMessage(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h1>Settings</h1>
      <p className="muted">Signed in as {email}</p>
      <button className="primary" onClick={() => void handleSignOut()}>Sign out</button>
      <button className="danger" disabled={busy} onClick={() => void handleDelete()}>
        {busy ? 'Deleting…' : 'Delete all my workout data'}
      </button>
      {message && <p className="muted">{message}</p>}
      <p className="muted">Only you can see your workouts. To remove your account completely, ask the app owner.</p>
    </>
  )
}
