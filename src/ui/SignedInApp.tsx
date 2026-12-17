import { useCallback, useEffect, useMemo, useState } from 'react'
import { loadSettings, saveUnits } from '../data/programs'
import type { HeightUnit, WeightUnit } from '../domain/units'
import { AppContext, type AppState } from './appContext'
import { WorkoutScreen } from './WorkoutScreen'
import { ProgramsScreen } from './ProgramsScreen'
import { HistoryScreen } from './HistoryScreen'
import { ProgressScreen } from './ProgressScreen'
import { SettingsScreen } from './SettingsScreen'
import { errorMessage } from './errorMessage'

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

// Hides the floating tab bar while a text field has focus, so it can't sit on top of the keyboard
function useTyping(): boolean {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    const isTextField = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(el.type))
    const onFocusIn = (e: FocusEvent) => setTyping(isTextField(e.target))
    // Focus can jump straight to another field; check where it landed after the blur settles
    const onFocusOut = () => setTimeout(() => setTyping(isTextField(document.activeElement)), 50)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
    }
  }, [])
  return typing
}

type Props = { userId: string; email: string }

export function SignedInApp({ userId, email }: Props) {
  const [units, setUnitsState] = useState<{ weightUnit: WeightUnit; heightUnit: HeightUnit } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [tab, setTab] = useState<Tab>('workout')
  const [focused, setFocused] = useState(false) // a workout or the program editor is open: hide the tab bar
  const typing = useTyping()

  useEffect(() => {
    let cancelled = false
    loadSettings()
      .then((s) => {
        if (!cancelled) setUnitsState({ weightUnit: s.weightUnit, heightUnit: s.heightUnit })
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [reload])

  const setUnits = useCallback(
    async (next: { weightUnit?: WeightUnit; heightUnit?: HeightUnit }) => {
      await saveUnits(userId, next)
      setUnitsState((prev) => (prev ? { ...prev, ...next } : prev))
    },
    [userId],
  )

  const app = useMemo<AppState | null>(
    () => (units ? { userId, email, ...units, setUnits } : null),
    [userId, email, units, setUnits],
  )

  function openTab(next: Tab) {
    setTab(next)
    window.scrollTo(0, 0) // each tab starts at the top, not where the last one was scrolled
  }

  if (loadError) {
    return (
      <main className="screen">
        <h1>Couldn't load your data</h1>
        <p className="error">{loadError}</p>
        <button className="primary" onClick={() => { setLoadError(null); setReload((r) => r + 1) }}>Try again</button>
      </main>
    )
  }
  if (!app) return <main className="screen"><p className="muted">Loading…</p></main>

  const hideTabs = focused || typing

  return (
    <AppContext.Provider value={app}>
      <main className={focused ? 'screen with-bar' : hideTabs ? 'screen' : 'screen with-tabs'}>
        {tab === 'workout' && <WorkoutScreen onOpenPrograms={() => openTab('programs')} onFocusChange={setFocused} />}
        {tab === 'programs' && <ProgramsScreen userId={userId} onFocusChange={setFocused} />}
        {tab === 'history' && <HistoryScreen />}
        {tab === 'progress' && <ProgressScreen />}
        {tab === 'settings' && <SettingsScreen email={email} userId={userId} />}
      </main>
      <nav className="tabs" aria-label="Main" hidden={hideTabs}>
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
    </AppContext.Provider>
  )
}
