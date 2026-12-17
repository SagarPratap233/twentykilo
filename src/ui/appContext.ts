import { createContext, useContext } from 'react'
import type { HeightUnit, WeightUnit } from '../domain/units'

// Things almost every screen needs, loaded once after sign-in
export type AppState = {
  userId: string
  email: string
  weightUnit: WeightUnit
  heightUnit: HeightUnit
  setUnits: (units: { weightUnit?: WeightUnit; heightUnit?: HeightUnit }) => Promise<void>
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
