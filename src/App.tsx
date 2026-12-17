import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './data/supabase'
import { AuthScreen } from './ui/AuthScreen'
import { SetPasswordScreen } from './ui/SetPasswordScreen'
import { SignedInApp } from './ui/SignedInApp'

// Read before Supabase clears the link, so a reset email always lands on "set a new password"
// even if the PASSWORD_RECOVERY event fires before we subscribe
const openedFromResetEmail = /(^|[#&?])type=recovery(&|$)/.test(window.location.hash + window.location.search)

// Decides between sign-in, "set a new password" (from a reset email) and the app itself
export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovering, setRecovering] = useState(openedFromResetEmail)

  useEffect(() => {
    // Restore a saved session when the app opens.
    // If this fails (offline, storage blocked) show sign-in instead of loading forever.
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setLoading(false))
    // Stay in sync with sign-in, sign-out and token refresh
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => subscription.unsubscribe()
  }, [])

  if (loading) return <main className="screen"><p className="muted">Loading…</p></main>
  if (recovering && session) return <SetPasswordScreen onDone={() => setRecovering(false)} />
  if (!session) return <AuthScreen />
  return <SignedInApp key={session.user.id} userId={session.user.id} email={session.user.email ?? ''} />
}
