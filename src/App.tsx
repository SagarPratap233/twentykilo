import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './data/supabase'
import { signOut } from './data/auth'
import { AuthScreen } from './ui/AuthScreen'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Restore a saved session when the app opens
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    // Stay in sync with sign-in, sign-out and token refresh
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })
    return () => subscription.unsubscribe()
  }, [])

  if (loading) return <main className="screen"><p>Loading…</p></main>
  if (!session) return <AuthScreen />

  return (
    <main className="screen">
      <h1>TwentyKilo</h1>
      <p>Signed in as {session.user.email}</p>
      <button className="primary" onClick={() => void signOut()}>Sign out</button>
    </main>
  )
}
