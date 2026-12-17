import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { loadSettings, saveUnits } from '../data/programs'
import { loadConsents, loadProfile } from '../data/account'
import { signOut } from '../data/auth'
import { clearDraft } from '../data/draft'
import type { HeightUnit, WeightUnit } from '../domain/units'
import type { Consents, Profile } from '../domain/profile'
import { AppContext, type AppState, type View } from './appContext'
import { WorkoutScreen } from './WorkoutScreen'
import { ProgramsScreen } from './ProgramsScreen'
import { HistoryScreen } from './HistoryScreen'
import { ProgressScreen } from './ProgressScreen'
import { SettingsScreen } from './SettingsScreen'
import { ConsentScreen } from './ConsentScreen'
import { OnboardingScreen } from './OnboardingScreen'
import { PrivacyScreen } from './PrivacyScreen'
// Loaded when first opened, so the workout screens start fast
const ImportScreen = lazy(() => import('./ImportScreen').then((m) => ({ default: m.ImportScreen })))
const FoodScreen = lazy(() => import('./FoodScreen').then((m) => ({ default: m.FoodScreen })))
const GoalScreen = lazy(() => import('./GoalScreen').then((m) => ({ default: m.GoalScreen })))
import { errorMessage } from './errorMessage'

type Tab = 'workout' | 'food' | 'history' | 'progress' | 'settings'

// Simple line icons (24×24, drawn with the current text colour)
const ICONS: Record<Tab, string> = {
  workout: 'M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11',
  food: 'M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 2-3 5-3 8h3v10',
  history: 'M12 7v5l3 2M3.05 11a9 9 0 1 1 .5 4M3 5v6h6',
  progress: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'workout', label: 'Today' },
  { id: 'food', label: 'Food' },
  { id: 'history', label: 'History' },
  { id: 'progress', label: 'Progress' },
  { id: 'settings', label: 'Settings' },
]

// Pages opened from a tab highlight the tab they belong to
const PARENT: Record<View, Tab> = {
  workout: 'workout', food: 'food', history: 'history', progress: 'progress', settings: 'settings',
  programs: 'workout', import: 'settings', privacy: 'settings', goal: 'food',
}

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

type Loaded = { weightUnit: WeightUnit; heightUnit: HeightUnit; profile: Profile; consents: Consents }
type Props = { userId: string; email: string }

export function SignedInApp({ userId, email }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [view, setView] = useState<View>('workout')
  const [focused, setFocused] = useState(false) // a workout or the program editor is open: hide the tab bar
  const [privacyFirst, setPrivacyFirst] = useState(false) // reading the notice from the consent screen
  const typing = useTyping()

  useEffect(() => {
    let cancelled = false
    Promise.all([loadSettings(), loadProfile(), loadConsents()])
      .then(([s, profile, consents]) => {
        if (!cancelled) setLoaded({ weightUnit: s.weightUnit, heightUnit: s.heightUnit, profile, consents })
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
      setLoaded((prev) => (prev ? { ...prev, ...next } : prev))
    },
    [userId],
  )
  const setProfile = useCallback((profile: Profile) => setLoaded((prev) => (prev ? { ...prev, profile } : prev)), [])
  const setConsents = useCallback((consents: Consents) => setLoaded((prev) => (prev ? { ...prev, consents } : prev)), [])
  const open = useCallback((next: View) => {
    setView(next)
    setFocused(false)
    window.scrollTo(0, 0) // each page starts at the top, not where the last one was scrolled
  }, [])

  const app = useMemo<AppState | null>(
    () => (loaded ? { userId, email, ...loaded, setUnits, setProfile, setConsents, open } : null),
    [userId, email, loaded, setUnits, setProfile, setConsents, open],
  )

  async function leave() {
    clearDraft()
    await signOut().catch(() => undefined)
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

  // First use: consent, then a short onboarding
  if (!app.consents.account) {
    return (
      <AppContext.Provider value={app}>
        <main className="screen">
          {privacyFirst ? (
            <PrivacyScreen onBack={() => setPrivacyFirst(false)} />
          ) : (
            <ConsentScreen onDone={setConsents} onPrivacy={() => setPrivacyFirst(true)} onSignOut={() => void leave()} />
          )}
        </main>
      </AppContext.Provider>
    )
  }
  if (!app.profile.onboardedAt) {
    return (
      <AppContext.Provider value={app}>
        <main className="screen">
          <OnboardingScreen
            profile={app.profile}
            onDone={(profile, start) => {
              setProfile(profile)
              open(start === 'import' ? 'import' : 'programs')
            }}
          />
        </main>
      </AppContext.Provider>
    )
  }

  const hideTabs = focused || typing
  const activeTab = PARENT[view]

  return (
    <AppContext.Provider value={app}>
      <main className={focused ? 'screen with-bar' : hideTabs ? 'screen' : 'screen with-tabs'}>
        {view === 'workout' && <WorkoutScreen onOpenPrograms={() => open('programs')} onFocusChange={setFocused} />}
        {view === 'programs' && <ProgramsScreen userId={userId} onFocusChange={setFocused} />}
        <Suspense fallback={<p className="muted">Loading…</p>}>
          {view === 'food' && <FoodScreen onFocusChange={setFocused} />}
          {view === 'import' && <ImportScreen onDone={() => open('workout')} />}
          {view === 'goal' && <GoalScreen onDone={() => open('food')} />}
        </Suspense>
        {view === 'history' && <HistoryScreen />}
        {view === 'progress' && <ProgressScreen />}
        {view === 'settings' && <SettingsScreen />}
        {view === 'privacy' && <PrivacyScreen onBack={() => open('settings')} />}
      </main>
      <nav className="tabs" aria-label="Main" hidden={hideTabs}>
        <div className="tabs-inner">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={activeTab === t.id ? 'tab active' : 'tab'}
              aria-current={view === t.id ? 'page' : undefined}
              onClick={() => open(t.id)}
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
