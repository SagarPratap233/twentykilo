import { FeedbackForm } from './ui/FeedbackForm'

// Shown when the app crashes, instead of a blank page
export function CrashScreen() {
  return (
    <main className="screen">
      <h1>Something went wrong</h1>
      <p className="muted">The app hit an unexpected problem. Any workout in progress is saved on this phone.</p>
      <button className="primary" onClick={() => window.location.reload()}>Reload the app</button>
      <FeedbackForm route="crash" />
    </main>
  )
}
