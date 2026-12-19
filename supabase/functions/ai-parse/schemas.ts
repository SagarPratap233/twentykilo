// What each AI action accepts and returns. Pure (zod only), so the tests in src/ run against the same file.
// Output schemas use nullable instead of optional: structured outputs need every field present.
import { z } from 'zod'

const MAX_IMAGE_B64 = 7_000_000 // ~5 MB of image after base64; the phone resizes to 1568 px first, so real ones are far smaller

export const ImageInput = z.object({
  media_type: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  data: z.string().min(100).max(MAX_IMAGE_B64),
})
export const FileInput = z.object({
  media_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  data: z.string().min(100).max(MAX_IMAGE_B64 * 2),
})

// ---- Meals (Step 9). The model names foods and portions; it never gives calories. ----

export const MealItem = z.object({
  name: z.string().describe('Common name of one food, e.g. "roti", "dal tadka", "paneer bhurji"'),
  quantity: z.number().describe('How many of the unit, e.g. 2 for "2 rotis"; grams when unit is "g"'),
  unit: z.string().describe('One of: g, ml, piece, katori, bowl, roti, ladle, scoop, glass, tbsp, tsp, cup, plate, slice, serving'),
  preparation: z.string().nullable().describe('How it was cooked if stated or visible, e.g. "fried", "with ghee"; else null'),
  confidence: z.number().describe('0 to 1: how sure you are of the food and the amount'),
  estimate: z
    .object({
      grams: z.number().describe('Your best estimate of the weight of this amount in grams'),
      kcal: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    })
    .describe('Best estimate of the nutrients for this amount. Used only when the food is not in the database; the user checks it.'),
})
export const MealItems = z.object({ items: z.array(MealItem) })
export type MealItemsT = z.infer<typeof MealItems>

export const MealTextPayload = z.object({ text: z.string().trim().min(2).max(1000) })
export const MealImagePayload = z.object({ image: ImageInput, note: z.string().max(300).nullable().default(null) })

const Nutrients = z.object({
  kcal: z.number().nullable(),
  protein_g: z.number().nullable(),
  carbs_g: z.number().nullable(),
  fat_g: z.number().nullable(),
  fibre_g: z.number().nullable(),
})
export const MealLabel = z.object({
  product_name: z.string().nullable(),
  serving_size_g: z.number().nullable().describe('Printed serving size in grams (or ml), null if not printed'),
  per_serving: Nutrients.describe('Values printed per serving; null for any value not printed'),
  per_100g: Nutrients.describe('Values printed per 100 g / 100 ml; null for any value not printed'),
  readable: z.boolean().describe('false if the label is not a nutrition table or is unreadable'),
})
export type MealLabelT = z.infer<typeof MealLabel>

export const MealMatchPayload = z.object({
  items: z
    .array(
      z.object({
        name: z.string().max(120),
        preparation: z.string().max(120).nullable(),
        candidates: z.array(z.object({ id: z.number().int(), name: z.string().max(200) })).max(5),
      }),
    )
    .min(1)
    .max(20),
})
export const MealMatch = z.object({
  matches: z.array(
    z.object({
      index: z.number().int().describe('Index of the item in the request'),
      food_id: z.number().int().nullable().describe('id of the candidate that is the same food, or null if none is'),
    }),
  ),
})

// ---- Import (Step 5) ----

export const ImportMappingPayload = z.object({
  headers: z.array(z.string().max(100)).min(1).max(80),
  rows: z.array(z.array(z.string().max(200)).max(80)).max(20),
  exercise_names: z.array(z.string().max(100)).max(300),
  catalog: z.array(z.object({ id: z.string().max(40), name: z.string().max(80) })).max(300),
})
export const ImportMapping = z.object({
  layout: z.enum(['one_set_per_row', 'sets_in_one_row', 'set_per_column']),
  columns: z.object({
    date: z.string().describe('Header of the date (or date-time) column'),
    workout_name: z.string().nullable(),
    exercise: z.string(),
    weight: z.string().nullable().describe('Header of the weight column; null if weight is inside set cells'),
    reps: z.string().nullable().describe('Header of the reps column (one_set_per_row / sets_in_one_row)'),
    sets: z.string().nullable().describe('Header of the number-of-sets column (sets_in_one_row only)'),
    set_columns: z.array(z.string()).describe('Headers of the per-set columns, in order (set_per_column only); else []'),
  }),
  set_cell: z.enum(['reps', 'weight_x_reps', 'reps_x_weight']).describe('What a per-set cell holds (set_per_column); "reps" otherwise'),
  date_format: z.enum(['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD-MM-YYYY', 'DD.MM.YYYY']),
  unit: z.enum(['kg', 'lb']),
  exercise_matches: z.array(
    z.object({
      name: z.string(),
      exercise_id: z.string().nullable().describe('id from the catalog that is the same exercise, or null'),
      confidence: z.number(),
    }),
  ),
})
export type ImportMappingT = z.infer<typeof ImportMapping>

export const ImportExtractPayload = z.object({ files: z.array(FileInput).min(1).max(20) })
export const ImportExtract = z.object({
  rows: z.array(
    z.object({
      date: z.string().describe('YYYY-MM-DD'),
      workout_name: z.string().nullable(),
      exercise: z.string(),
      weight: z.number().nullable().describe('Weight per set in the unit given; null for bodyweight'),
      unit: z.enum(['kg', 'lb']),
      sets: z.number().int().describe('Number of sets with this weight and reps'),
      reps: z.number().int(),
      confidence: z.number(),
    }),
  ),
})
export type ImportExtractT = z.infer<typeof ImportExtract>

// ---- Body-composition reports (Step 11) ----

export const BcaPayload = z.object({ file: FileInput })
export const BcaExtract = z.object({
  readable: z.boolean().describe('false if this is not a body-composition report or the numbers cannot be read'),
  report_date: z.string().nullable().describe('Test date as YYYY-MM-DD, null if not printed'),
  device: z.string().nullable().describe('Make and model of the machine or app, if printed'),
  weight_kg: z.number().nullable(),
  skeletal_muscle_kg: z.number().nullable().describe('Skeletal muscle mass (SMM), not total lean mass'),
  fat_mass_kg: z.number().nullable(),
  lean_mass_kg: z.number().nullable().describe('Fat-free or lean body mass'),
  body_fat_pct: z.number().nullable(),
  visceral_level: z.number().nullable().describe('Visceral fat level or rating, not an area in cm²'),
  bmr_kcal: z.number().nullable(),
  body_water_kg: z.number().nullable().describe('Total body water in kg or litres'),
  segmental_lean_kg: z
    .object({ left_arm: z.number().nullable(), right_arm: z.number().nullable(), left_leg: z.number().nullable(), right_leg: z.number().nullable(), trunk: z.number().nullable() })
    .nullable(),
})
export type BcaExtractT = z.infer<typeof BcaExtract>

// ---- Weekly summary (Step 12): only totals the app already calculated ----

const stat = z.number().min(-10_000).max(10_000).nullable()
export const WeeklyPayload = z.object({
  avg_kcal: stat, target_kcal: stat, protein_days_hit: stat, food_days_logged: stat,
  workouts_done: stat, workouts_planned: stat, weight_change_kg: stat, goal: z.enum(['cut', 'recomp', 'lean_bulk', 'maintain']).nullable(),
}).strict()
export const WeeklySummary = z.object({ observation: z.string().describe('One or two short sentences') })

// The request body every action shares
export const RequestBody = z.object({ action: z.string().regex(/^[a-z_]{2,40}$/), payload: z.unknown() })

// Checks the model's answers beyond their shape: numbers in a sane range
export function plausibleMeal(m: MealItemsT): string | null {
  for (const i of m.items) {
    if (!(i.quantity > 0 && i.quantity <= 5000)) return `implausible quantity for ${i.name}`
    if (!(i.confidence >= 0 && i.confidence <= 1)) return 'confidence out of range'
    const e = i.estimate
    if (!(e.grams > 0 && e.grams <= 5000)) return `implausible weight for ${i.name}`
    if (!(e.kcal >= 0 && e.kcal <= e.grams * 9.5 + 1)) return `implausible calories for ${i.name}`
    if (!(e.protein_g >= 0 && e.carbs_g >= 0 && e.fat_g >= 0 && e.protein_g + e.carbs_g + e.fat_g <= e.grams + 1)) return `implausible macros for ${i.name}`
  }
  return null
}
