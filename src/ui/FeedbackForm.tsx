import { useState } from 'react'
import { sendFeedback } from '../data/feedback'
import { errorMessage } from './errorMessage'

// "Report a problem": in Settings and on the crash screen
export function FeedbackForm({ route }: { route: string }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function send() {
    setBusy(true)
    setMessage(null)
    try {
      await sendFeedback(text, route)
      setText('')
      setOpen(false)
      setMessage('Sent. Thank you!')
    } catch (err) {
      setMessage(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2>Something wrong?</h2>
      {open ? (
        <>
          <label className="field">
            What happened?
            <textarea rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="What you tapped, and what you expected" />
          </label>
          <p className="muted small-note">Sends your words, the page you were on, the app version and your phone type. No health data or screenshots.</p>
          <button className="primary" disabled={busy || text.trim().length < 3} onClick={() => void send()}>{busy ? 'Sending…' : 'Send report'}</button>
          <button className="link" onClick={() => setOpen(false)}>Cancel</button>
        </>
      ) : <button className="ghost" onClick={() => setOpen(true)}>Report a problem</button>}
      {message && <p className="muted" role="status">{message}</p>}
    </section>
  )
}
