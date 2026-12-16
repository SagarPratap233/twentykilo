import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './data/supabase'
import { AuthScreen } from './ui/AuthScreen'
import { WorkoutScreen } from './ui/WorkoutScreen'
import { ProgramsScreen } from './ui/ProgramsScreen'
import { HistoryScreen } from './ui/HistoryScreen'
import { ProgressScreen } from './ui/ProgressScreen'
import { SettingsScreen } from './ui/SettingsScreen'

type Tab = 'workout' | 'programs' | 'history' | 'progress' | 'settings'

// Simple line icons (24×24, drawn with the current text colour)
const ICONS: Record<Tab, string> = {
  workout: 'M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11',
  programs: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  history: 'M12 7v5l3 2M3.05 11a9 9 0 1 1 .5 4M3 5v6h6',
  progress: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'workout', label: 'Today' },
  { id: 'programs', label: 'Programs' },
  { id: 'history', label: 'History' },
  { id: 'progress', label: 'Progress' },
  { id: 'settings', label: 'Settings' },
]

function TabIcon({ tab }: { tab: Tab }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[tab]} />
    </svg>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('workout')
  const [focused, setFocused] = useState(false) // a workout is open full screen: hide the tab bar

  useEffect(() => {
    // Restore a saved session when the app opens
    // If this fails (offline, storage blocked) show sign-in instead of loading forever
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setLoading(false))
    // Stay in sync with sign-in, sign-out and token refresh
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })
    return () => subscription.unsubscribe()
  }, [])

  function openTab(next: Tab) {
    setTab(next)
    window.scrollTo(0, 0) // each tab starts at the top, not where the last one was scrolled
  }

  if (loading) return <main className="screen"><p className="muted">Loading…</p></main>
  if (!session) return <AuthScreen />

  return (
    <>
      <main className={focused ? 'screen with-bar' : 'screen with-tabs'}>
        {tab === 'workout' && <WorkoutScreen onOpenPrograms={() => openTab('programs')} onFocusChange={setFocused} />}
        {tab === 'programs' && <ProgramsScreen userId={session.user.id} />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'progress' && <ProgressScreen />}
        {tab === 'settings' && <SettingsScreen email={session.user.email ?? ''} userId={session.user.id} />}
      </main>
      <nav className="tabs" aria-label="Main" hidden={focused}>
        <div className="tabs-inner">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? 'tab active' : 'tab'}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => openTab(t.id)}
            >
              <TabIcon tab={t.id} />
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </>
  )
}
