// Calorie and macro targets, with every step written out so the "How this is calculated" sheet can show it.
// Safety rails: never below BMR or 1,500 kcal (men) / 1,200 kcal (women); goal rate capped at 1% of body weight a week.
import type { Goal, Sex } from './profile'

export const KCAL_PER_KG = 7700
export const MAX_RATE = 0.01 // 1% of body weight per week
export const KCAL_FLOOR: Record<Sex, number> = { male: 1500, female: 1200 }
export const DEFAULT_ACTIVITY = 1.375 // light activity + lifting 3×/week: deliberately conservative until steps exist

// Suggested weekly change as a fraction of body weight (negative = loss)
export const DEFAULT_RATE: Record<Goal, number> = { cut: -0.005, recomp: -0.0025, lean_bulk: 0.0025, maintain: 0 }
export const RATE_CHOICES: Record<Goal, number[]> = {
  cut: [-0.0025, -0.005, -0.0075, -0.01],
  recomp: [-0.0025, 0],
  lean_bulk: [0.0025, 0.005],
  maintain: [0],
}
const PROTEIN_G_PER_KG: Record<Goal, number> = { cut: 2.2, recomp: 2.0, lean_bulk: 1.8, maintain: 1.6 }

export type TargetInputs = {
  sex: Sex
  ageYears: number
  heightCm: number
  weightKg: number // trend weight
  leanMassKg: number | null // from a body-composition report (Step 11)
  bodyFatPct: number | null
  activityFactor: number
  measuredTdeeKcal?: number | null // real maintenance from logs (Step 12); replaces BMR × activity
  goal: Goal
  ratePerWeek: number // fraction of body weight, e.g. -0.005
}

export type Macros = { kcal: number; proteinG: number; fatG: number; carbsG: number }
export type Step = { label: string; detail: string; value: string }
export type Suggestion = Macros & { bmr: number; tdee: number; floor: number; raisedToFloor: boolean; rateCapped: boolean; steps: Step[] }

const r0 = (n: number) => Math.round(n)
const r10 = (n: number) => Math.round(n / 10) * 10
const f1 = (n: number) => (Math.round(n * 10) / 10).toString()
const f2 = (n: number) => (Math.round(n * 100) / 100).toString() // weights: enough digits to redo the sum on a calculator

export function bmr(i: TargetInputs): { kcal: number; step: Step } {
  if (i.leanMassKg !== null && i.leanMassKg > 0) {
    const kcal = 370 + 21.6 * i.leanMassKg
    return { kcal, step: { label: 'BMR (Katch-McArdle, from lean mass)', detail: `370 + 21.6 × ${f1(i.leanMassKg)} kg lean mass`, value: `${r0(kcal)} kcal` } }
  }
  const base = 10 * i.weightKg + 6.25 * i.heightCm - 5 * i.ageYears
  const kcal = base + (i.sex === 'male' ? 5 : -161)
  return {
    kcal,
    step: {
      label: 'BMR (Mifflin-St Jeor)',
      detail: `10 × ${f2(i.weightKg)} kg + 6.25 × ${f1(i.heightCm)} cm − 5 × ${i.ageYears} y ${i.sex === 'male' ? '+ 5' : '− 161'}`,
      value: `${r0(kcal)} kcal`,
    },
  }
}

// Protein is set from a sensible reference weight: lean mass when it's known and body fat is high,
// or the weight at BMI 25 when BMI is over 30, so it isn't inflated by body fat
function proteinBasis(i: TargetInputs): { kg: number; detail: string; perKg: number } {
  const perKg = PROTEIN_G_PER_KG[i.goal]
  const highFat = i.bodyFatPct !== null && i.bodyFatPct > (i.sex === 'male' ? 25 : 32)
  if (highFat && i.leanMassKg !== null) {
    return { kg: i.leanMassKg, detail: `lean mass ${f1(i.leanMassKg)} kg (body fat ${f1(i.bodyFatPct!)}% is high)`, perKg: Math.min(2.6, perKg + 0.4) }
  }
  const bmi = i.weightKg / (i.heightCm / 100) ** 2
  if (bmi > 30) {
    const ref = 25 * (i.heightCm / 100) ** 2
    return { kg: ref, detail: `${f1(ref)} kg (weight at BMI 25; your BMI is ${f1(bmi)})`, perKg }
  }
  return { kg: i.weightKg, detail: `body weight ${f2(i.weightKg)} kg`, perKg }
}

export function suggestTargets(i: TargetInputs): Suggestion {
  const steps: Step[] = []
  const b = bmr(i)
  steps.push(b.step)

  const measured = i.measuredTdeeKcal ?? null
  const tdee = measured ?? b.kcal * i.activityFactor
  steps.push(measured !== null
    ? { label: 'Daily energy use', detail: 'measured from your own food and weight logs', value: `${r0(tdee)} kcal` }
    : { label: 'Daily energy use', detail: `BMR ${r0(b.kcal)} × activity ${i.activityFactor}`, value: `${r0(tdee)} kcal` })

  const rate = Math.max(-MAX_RATE, Math.min(MAX_RATE, i.ratePerWeek))
  const rateCapped = rate !== i.ratePerWeek
  const delta = (rate * i.weightKg * KCAL_PER_KG) / 7
  steps.push({
    label: 'Goal adjustment',
    detail: `${f2(rate * 100)}% × ${f2(i.weightKg)} kg = ${f2(rate * i.weightKg)} kg/week × 7,700 kcal/kg ÷ 7 days${rateCapped ? ' (capped at 1%/week)' : ''}`,
    value: `${delta >= 0 ? '+' : '−'}${Math.abs(r0(delta))} kcal`,
  })

  const floor = Math.max(b.kcal, KCAL_FLOOR[i.sex])
  let kcal = r10(tdee + delta)
  const raisedToFloor = kcal < floor
  if (raisedToFloor) kcal = Math.ceil(floor / 10) * 10
  steps.push({
    label: 'Calories',
    detail: raisedToFloor
      ? `${r10(tdee + delta)} kcal would be below the safe minimum (the higher of your BMR and ${KCAL_FLOOR[i.sex].toLocaleString()} kcal), so it is raised`
      : `${r0(tdee)} ${delta >= 0 ? '+' : '−'} ${Math.abs(r0(delta))}, rounded to 10`,
    value: `${kcal} kcal`,
  })

  const basis = proteinBasis(i)
  const proteinG = r0(basis.kg * basis.perKg)
  steps.push({ label: 'Protein', detail: `${basis.perKg} g/kg × ${basis.detail}`, value: `${proteinG} g` })

  const fatFloorG = 0.6 * i.weightKg
  let fatG = r0(Math.max(fatFloorG, (0.25 * kcal) / 9))
  let carbsKcal = kcal - proteinG * 4 - fatG * 9
  if (carbsKcal < 0) {
    fatG = r0(Math.max(fatFloorG, (kcal - proteinG * 4) / 9))
    carbsKcal = Math.max(0, kcal - proteinG * 4 - fatG * 9)
  }
  steps.push({ label: 'Fat', detail: `the higher of 0.6 g/kg × ${f2(i.weightKg)} kg (${r0(fatFloorG)} g) and 25% × ${kcal} kcal ÷ 9 (${r0((0.25 * kcal) / 9)} g)`, value: `${fatG} g` })
  const carbsG = r0(carbsKcal / 4)
  steps.push({ label: 'Carbs', detail: `(${kcal} − ${proteinG} × 4 − ${fatG} × 9) ÷ 4: the rest of the calories`, value: `${carbsG} g` })

  return { kcal, proteinG, fatG, carbsG, bmr: r0(b.kcal), tdee: r0(tdee), floor: r0(floor), raisedToFloor, rateCapped, steps }
}

// A target the user typed. Below the floor is allowed only after they confirm the warning.
export function manualWarning(kcal: number, sex: Sex, bmrKcal: number): string | null {
  const floor = Math.max(bmrKcal, KCAL_FLOOR[sex])
  if (kcal < floor) {
    return `${kcal} kcal is below the safe minimum for you (${Math.round(floor)} kcal). Eating this little for long can cost muscle and health. Talk to a doctor or dietitian first.`
  }
  return null
}

export function macroKcal(m: Pick<Macros, 'proteinG' | 'fatG' | 'carbsG'>): number {
  return m.proteinG * 4 + m.fatG * 9 + m.carbsG * 4
}

// tdee and floor are what the calculation used when this target was set (null if unknown)
export type TargetRow = Macros & { effectiveFrom: string; method: 'calculated' | 'manual'; tdee?: number | null; floor?: number | null; measured?: boolean }

// Past days use the target that applied then
export function targetOn(rows: TargetRow[], date: string): TargetRow | null {
  let found: TargetRow | null = null
  for (const r of [...rows].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))) if (r.effectiveFrom <= date) found = r
  return found
}
