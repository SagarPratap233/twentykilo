// Weights are always stored as whole grams. This module is the only place that turns grams into
// kilograms or pounds for people, and the only place that knows what weights can actually be loaded.

export type WeightUnit = 'kg' | 'lb'
export type HeightUnit = 'cm' | 'ftin'
export type Equipment = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight'

export const G_PER_LB = 453.59237
const G_PER_UNIT: Record<WeightUnit, number> = { kg: 1000, lb: G_PER_LB }

// Smallest jump you can make on each kind of equipment, in the unit's own numbers
const STEP: Record<WeightUnit, Record<Equipment, number>> = {
  kg: { barbell: 2.5, dumbbell: 1, cable: 2.5, machine: 2.5, bodyweight: 0.5 },
  lb: { barbell: 5, dumbbell: 5, cable: 5, machine: 5, bodyweight: 2.5 },
}
export const BAR: Record<WeightUnit, number> = { kg: 20, lb: 45 }
export const PLATES: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
}

// "2.5", "2,5", " 60 " → number; anything else (empty, "abc", "1.2.3") → null
export function parseDecimal(text: string): number | null {
  const cleaned = text.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$|^\.\d+$|^\d+\.$/.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}

export function toGrams(value: number, unit: WeightUnit): number {
  return Math.round(value * G_PER_UNIT[unit])
}

// What someone typed (in their unit) → whole grams, or null if it isn't a number
export function gramsFromInput(value: string | number, unit: WeightUnit): number | null {
  const n = typeof value === 'number' ? value : parseDecimal(value)
  return n === null || n < 0 ? null : toGrams(n, unit)
}

// Exact value in the unit (for arithmetic, not display)
export function inUnit(g: number, unit: WeightUnit): number {
  return g / G_PER_UNIT[unit]
}

// Display number without the unit: kg to 2 decimals, lb to the nearest 0.5 (so 60 kg is "132.5", never "132.28")
export function weightNumber(g: number, unit: WeightUnit): string {
  const v = inUnit(g, unit)
  const rounded = unit === 'kg' ? Math.round(v * 100) / 100 : Math.round(v * 2) / 2
  return `${Object.is(rounded, -0) ? 0 : rounded}`
}

export function formatWeight(g: number, unit: WeightUnit): string {
  return `${weightNumber(g, unit)} ${unit}`
}

// Compact form for lists: "72.5kg", "BW" for bodyweight-only
export function weightShort(g: number, unit: WeightUnit): string {
  return g === 0 ? 'BW' : `${weightNumber(g, unit)}${unit}`
}

export function loadableStepG(unit: WeightUnit, equipment: Equipment): number {
  return toGrams(STEP[unit][equipment], unit)
}

// Nearest weight you can actually put on the bar or pick off the rack, in grams
export function roundToLoadable(g: number, unit: WeightUnit, equipment: Equipment): number {
  const step = STEP[unit][equipment]
  return toGrams(Math.round(inUnit(g, unit) / step) * step, unit)
}

// Same, but never rounds up (for deloads)
export function roundDownToLoadable(g: number, unit: WeightUnit, equipment: Equipment): number {
  const step = STEP[unit][equipment]
  return toGrams(Math.floor(inUnit(g, unit) / step + 1e-9) * step, unit)
}

// Lightest weight: the empty bar for barbells (20 kg / 45 lb), zero otherwise
export function floorG(unit: WeightUnit, equipment: Equipment): number {
  return equipment === 'barbell' ? toGrams(BAR[unit], unit) : 0
}

// A progression increment that makes sense in this unit: a whole number of loadable steps, at least one
// (2.5 kg on a barbell becomes 5 lb, 5 kg becomes 10 lb)
export function incrementForUnit(incrementG: number, unit: WeightUnit, equipment: Equipment): number {
  if (incrementG <= 0) return 0
  const step = STEP[unit][equipment]
  return toGrams(Math.max(1, Math.round(inUnit(incrementG, unit) / step)) * step, unit)
}

// Height: stored in millimetres
export function formatHeight(mm: number, unit: HeightUnit): string {
  if (unit === 'cm') return `${Math.round(mm / 10)} cm`
  const totalInches = Math.round(mm / 25.4)
  return `${Math.floor(totalInches / 12)}′ ${totalInches % 12}″`
}

export function mmFromHeight(unit: HeightUnit, a: number, b = 0): number {
  return unit === 'cm' ? Math.round(a * 10) : Math.round((a * 12 + b) * 25.4)
}
