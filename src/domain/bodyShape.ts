// A simple body outline from real numbers: height, lean mass, fat mass, and tape measurements when there are any.
// It is a drawing, not a scan. No "ideal" body anywhere: the only comparison is you, today and later.
import type { Sex } from './profile'
import type { Segments } from './bca'

export const POINTS = ['neck', 'shoulders', 'chest', 'waist', 'hips', 'upperArm', 'forearm', 'thigh', 'calf'] as const
export type Point = (typeof POINTS)[number]
export type Widths = Record<Point, number> // cm
export type BodyShape = { heightCm: number; front: Widths; side: Widths }
export type Tape = Partial<Record<Point, number>> // circumferences in cm

export type ShapeInput = { sex: Sex; heightCm: number; leanKg: number; fatKg: number; segments?: Segments; tape?: Tape }

// Typical circumference in cm (shoulders: breadth) at a reference build, and how much it changes for each
// extra kg/m² of lean mass and of fat mass. Illustrative averages, scaled by height.
type Row = [base: number, perLean: number, perFat: number]
const MODEL: Record<Sex, { heightCm: number; lean: number; fat: number; at: Record<Point, Row> }> = {
  male: {
    heightCm: 175, lean: 19, fat: 4,
    at: { neck: [37, 0.7, 0.7], shoulders: [46, 1, 0.35], chest: [96, 2.6, 2.2], waist: [81, 1, 4.2], hips: [95, 1.4, 2.6], upperArm: [31, 1.3, 0.7], forearm: [27, 0.7, 0.25], thigh: [55, 1.7, 1.3], calf: [37, 0.9, 0.5] },
  },
  female: {
    heightCm: 162, lean: 15.5, fat: 6.5,
    at: { neck: [32, 0.6, 0.5], shoulders: [40, 0.9, 0.35], chest: [88, 2, 2.2], waist: [72, 1, 3.4], hips: [97, 1.4, 3], upperArm: [27, 1.2, 0.9], forearm: [23.5, 0.6, 0.3], thigh: [56, 1.7, 1.6], calf: [35.5, 0.9, 0.5] },
  },
}
// Depth ÷ width of each cross-section (limbs and neck are round)
const DEPTH: Widths = { neck: 1, shoulders: 0.45, chest: 0.68, waist: 0.75, hips: 0.78, upperArm: 1, forearm: 1, thigh: 1, calf: 1 }

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export function circumferences(i: ShapeInput): Widths {
  const m = MODEL[i.sex]
  const h2 = (i.heightCm / 100) ** 2
  const lean = clamp(i.leanKg / h2, 11, 30) - m.lean
  const fat = clamp(i.fatKg / h2, 1, 35) - m.fat
  const scale = i.heightCm / m.heightCm
  const out = {} as Widths
  for (const p of POINTS) {
    const [base, perLean, perFat] = m.at[p]
    out[p] = Math.max(base * 0.6, base + perLean * lean + perFat * fat) * scale
  }
  // Arms or legs with more or less lean mass than usual for this body (an arm is about 5.5% of lean mass, a leg 16.5%)
  const limb = (kg: number | undefined, share: number) => (kg ? Math.sqrt(clamp(kg / (i.leanKg * share), 0.8, 1.25)) : 1)
  const [arm, leg] = [limb(i.segments?.armKg, 0.055), limb(i.segments?.legKg, 0.165)]
  out.upperArm *= arm
  out.forearm *= arm
  out.thigh *= leg
  out.calf *= leg
  return out
}

// Today's tape beats the model. For a later week the same correction is kept, so the change still shows.
export function bodyShape(now: ShapeInput, later: Pick<ShapeInput, 'leanKg' | 'fatKg'> = now): BodyShape {
  const modelNow = circumferences(now)
  const model = circumferences({ ...now, ...later })
  const front = {} as Widths
  const side = {} as Widths
  for (const p of POINTS) {
    const measured = now.tape?.[p]
    const c = measured ? measured * (model[p] / modelNow[p]) : model[p]
    // Shoulders are already a breadth; everything else is an ellipse of circumference ≈ π × (width + depth) ÷ 2
    front[p] = p === 'shoulders' ? c : (2 * c) / (Math.PI * (1 + DEPTH[p]))
    side[p] = front[p] * DEPTH[p]
  }
  return { heightCm: now.heightCm, front, side }
}
