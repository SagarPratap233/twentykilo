import { createContext, useContext } from 'react'
import type { HeightUnit, WeightUnit } from '../domain/units'
import type { Consents, Profile } from '../domain/profile'

// Places the app can show. The first five are tabs; the rest open on top of a tab.
export type View = 'workout' | 'food' | 'history' | 'progress' | 'settings' | 'programs' | 'import' | 'privacy' | 'goal'

// Things almost every screen needs, loaded once after sign-in
export type AppState = {
  userId: string
  email: string
  weightUnit: WeightUnit
  heightUnit: HeightUnit
  setUnits: (units: { weightUnit?: WeightUnit; heightUnit?: HeightUnit }) => Promise<void>
  profile: Profile
  setProfile: (p: Profile) => void
  consents: Consents
  setConsents: (c: Consents) => void
  open: (view: View) => void
}

export const AppContext = createContext<AppState | null>(null)

export function useApp(): AppState {
  const app = useContext(AppContext)
  if (!app) throw new Error('useApp must be used inside the signed-in app')
  return app
}

export function useUnit(): WeightUnit {
  return useApp().weightUnit
}
