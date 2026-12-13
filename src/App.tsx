import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './data/supabase'
import { AuthScreen } from './ui/AuthScreen'
import { WorkoutScreen } from './ui/WorkoutScreen'
import { HistoryScreen } from './ui/HistoryScreen'
import { SettingsScreen } from './ui/SettingsScreen'

type Tab = 'workout' | 'history' | 'settings'
const TABS: { id: Tab; label: string }[] = [
  { id: 'workout', label: 'Workout' },
  { id: 'history', label: 'History' },
  { id: 'settings', label: 'Settings' },
]

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('workout')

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
    <>
      <main className="screen with-tabs">
        {tab === 'workout' && <WorkoutScreen />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'settings' && <SettingsScreen email={session.user.email ?? ''} userId={session.user.id} />}
      </main>
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'tab active' : 'tab'} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
    </>
  )
}
