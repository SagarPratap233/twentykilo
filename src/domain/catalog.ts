export type Muscle =
  | 'chest' | 'back' | 'shoulders' | 'quads' | 'hamstrings'
  | 'glutes' | 'biceps' | 'triceps' | 'calves' | 'core'

import { floorG, roundToLoadable, type Equipment, type WeightUnit } from './units'
export type { Equipment }

export type Exercise = {
  id: string
  name: string
  muscles: Muscle[] // main muscles worked; each counts toward weekly sets
  type: 'compound' | 'isolation'
  equipment: Equipment
  incrementG: number
  demoId: string | null // folder in free-exercise-db; null = no demo yet
}

export const MUSCLES: Muscle[] = [
  'chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes', 'biceps', 'triceps', 'calves', 'core',
]

export const MUSCLE_LABELS: Record<Muscle, string> = {
  chest: 'Chest', back: 'Back', shoulders: 'Shoulders', quads: 'Quads', hamstrings: 'Hamstrings',
  glutes: 'Glutes', biceps: 'Biceps', triceps: 'Triceps', calves: 'Calves', core: 'Core',
}

export const CATALOG: Exercise[] = [
  // Barbell
  { id: 'squat', name: 'Squat', muscles: ['quads', 'glutes'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Barbell_Squat' },
  { id: 'front_squat', name: 'Front squat', muscles: ['quads', 'core'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: null },
  { id: 'bench', name: 'Bench press', muscles: ['chest', 'triceps'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Barbell_Bench_Press_-_Medium_Grip' },
  { id: 'incline_bench', name: 'Incline bench press', muscles: ['chest', 'shoulders'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Barbell_Incline_Bench_Press_-_Medium_Grip' },
  { id: 'ohp', name: 'Overhead press', muscles: ['shoulders', 'triceps'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Standing_Military_Press' },
  { id: 'row', name: 'Barbell row', muscles: ['back', 'biceps'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Bent_Over_Barbell_Row' },
  { id: 'deadlift', name: 'Deadlift', muscles: ['back', 'hamstrings', 'glutes'], type: 'compound', equipment: 'barbell', incrementG: 5000, demoId: 'Barbell_Deadlift' },
  { id: 'sumo_deadlift', name: 'Sumo deadlift', muscles: ['glutes', 'hamstrings', 'back'], type: 'compound', equipment: 'barbell', incrementG: 5000, demoId: 'Sumo_Deadlift' },
  { id: 'rdl', name: 'Romanian / stiff-leg deadlift', muscles: ['hamstrings', 'glutes'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Stiff-Legged_Barbell_Deadlift' },
  { id: 'hip_thrust', name: 'Hip thrust', muscles: ['glutes'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Barbell_Hip_Thrust' },
  { id: 'lunge', name: 'Barbell lunge', muscles: ['quads', 'glutes'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: 'Barbell_Lunge' },
  { id: 'barbell_curl', name: 'Barbell curl', muscles: ['biceps'], type: 'isolation', equipment: 'barbell', incrementG: 2500, demoId: 'Barbell_Curl' },
  { id: 'shrug', name: 'Barbell shrug', muscles: ['back'], type: 'isolation', equipment: 'barbell', incrementG: 2500, demoId: 'Barbell_Shrug' },
  { id: 'bench_feet_up', name: 'Feet-up bench press', muscles: ['chest', 'triceps'], type: 'compound', equipment: 'barbell', incrementG: 2500, demoId: null },
  { id: 'skullcrusher', name: 'Skullcrusher', muscles: ['triceps'], type: 'isolation', equipment: 'barbell', incrementG: 2500, demoId: null },
  // Dumbbell
  { id: 'db_press', name: 'Dumbbell shoulder press', muscles: ['shoulders', 'triceps'], type: 'compound', equipment: 'dumbbell', incrementG: 2000, demoId: 'Standing_Dumbbell_Press' },
  { id: 'incline_db_press', name: 'Incline dumbbell press', muscles: ['chest', 'shoulders'], type: 'compound', equipment: 'dumbbell', incrementG: 2000, demoId: null },
  { id: 'db_row', name: 'Dumbbell row', muscles: ['back', 'biceps'], type: 'compound', equipment: 'dumbbell', incrementG: 2000, demoId: 'Bent_Over_Two-Dumbbell_Row' },
  { id: 'split_squat', name: 'Dumbbell split squat', muscles: ['quads', 'glutes'], type: 'compound', equipment: 'dumbbell', incrementG: 2000, demoId: 'Split_Squat_with_Dumbbells' },
  { id: 'hammer_curl', name: 'Hammer curl', muscles: ['biceps'], type: 'isolation', equipment: 'dumbbell', incrementG: 2000, demoId: 'Alternate_Hammer_Curl' },
  { id: 'db_triceps_ext', name: 'Overhead triceps extension', muscles: ['triceps'], type: 'isolation', equipment: 'dumbbell', incrementG: 2000, demoId: 'Standing_Dumbbell_Triceps_Extension' },
  { id: 'lateral_raise', name: 'Lateral raise', muscles: ['shoulders'], type: 'isolation', equipment: 'dumbbell', incrementG: 1000, demoId: null },
  { id: 'db_curl', name: 'Dumbbell curl', muscles: ['biceps'], type: 'isolation', equipment: 'dumbbell', incrementG: 2000, demoId: null },
  { id: 'db_fly', name: 'Dumbbell fly', muscles: ['chest'], type: 'isolation', equipment: 'dumbbell', incrementG: 2000, demoId: null },
  { id: 'db_pullover', name: 'Dumbbell pullover', muscles: ['back', 'chest'], type: 'isolation', equipment: 'dumbbell', incrementG: 2000, demoId: null },
  { id: 'db_shrug', name: 'Dumbbell shrug', muscles: ['back'], type: 'isolation', equipment: 'dumbbell', incrementG: 2000, demoId: null },
  { id: 'front_raise', name: 'Front raise', muscles: ['shoulders'], type: 'isolation', equipment: 'dumbbell', incrementG: 1000, demoId: null },
  { id: 'rear_delt_raise', name: 'Rear delt raise', muscles: ['shoulders'], type: 'isolation', equipment: 'dumbbell', incrementG: 1000, demoId: null },
  { id: 'reverse_lunge', name: 'Reverse lunge', muscles: ['quads', 'glutes'], type: 'compound', equipment: 'dumbbell', incrementG: 2000, demoId: null },
  { id: 'wrist_curl', name: 'Wrist curl', muscles: [], type: 'isolation', equipment: 'dumbbell', incrementG: 1000, demoId: null },
  // Cable and machine
  { id: 'triceps_ext', name: 'Triceps extension', muscles: ['triceps'], type: 'isolation', equipment: 'cable', incrementG: 2500, demoId: null },
  { id: 'ab_pulldown', name: 'Ab pulldown', muscles: ['core'], type: 'isolation', equipment: 'cable', incrementG: 2500, demoId: null },
  { id: 'lat_pulldown', name: 'Lat pulldown', muscles: ['back', 'biceps'], type: 'compound', equipment: 'cable', incrementG: 2500, demoId: null },
  { id: 'cable_row', name: 'Seated cable row', muscles: ['back', 'biceps'], type: 'compound', equipment: 'cable', incrementG: 2500, demoId: null },
  { id: 'straight_arm_pulldown', name: 'Straight-arm pulldown', muscles: ['back'], type: 'isolation', equipment: 'cable', incrementG: 2500, demoId: 'Straight-Arm_Pulldown' },
  { id: 'triceps_pushdown', name: 'Triceps pushdown', muscles: ['triceps'], type: 'isolation', equipment: 'cable', incrementG: 2500, demoId: null },
  { id: 'face_pull', name: 'Face pull', muscles: ['shoulders', 'back'], type: 'isolation', equipment: 'cable', incrementG: 2500, demoId: null },
  { id: 'leg_press', name: 'Leg press', muscles: ['quads', 'glutes'], type: 'compound', equipment: 'machine', incrementG: 5000, demoId: null },
  { id: 'leg_curl', name: 'Leg curl', muscles: ['hamstrings'], type: 'isolation', equipment: 'machine', incrementG: 2500, demoId: null },
  { id: 'leg_extension', name: 'Leg extension', muscles: ['quads'], type: 'isolation', equipment: 'machine', incrementG: 2500, demoId: null },
  { id: 'calf_raise', name: 'Standing calf raise', muscles: ['calves'], type: 'isolation', equipment: 'machine', incrementG: 5000, demoId: 'Standing_Calf_Raises' },
  // Bodyweight
  { id: 'pullup', name: 'Pull-up', muscles: ['back', 'biceps'], type: 'compound', equipment: 'bodyweight', incrementG: 2500, demoId: null },
  { id: 'dips', name: 'Bench dips', muscles: ['triceps', 'chest'], type: 'compound', equipment: 'bodyweight', incrementG: 2500, demoId: 'Bench_Dips' },
  { id: 'plank', name: 'Plank', muscles: ['core'], type: 'isolation', equipment: 'bodyweight', incrementG: 0, demoId: null },
  { id: 'pushup', name: 'Push-up', muscles: ['chest', 'triceps'], type: 'compound', equipment: 'bodyweight', incrementG: 0, demoId: null },
  { id: 'hanging_knee_raise', name: 'Hanging knee raise', muscles: ['core'], type: 'isolation', equipment: 'bodyweight', incrementG: 0, demoId: null },
  { id: 'ab_roller', name: 'Ab roller', muscles: ['core'], type: 'isolation', equipment: 'bodyweight', incrementG: 0, demoId: 'Ab_Roller' },
]

const BY_ID = new Map(CATALOG.map((e) => [e.id, e]))

export function findExercise(id: string): Exercise | undefined {
  return BY_ID.get(id)
}

export function searchExercises(query: string, muscle: Muscle | 'all'): Exercise[] {
  const q = query.trim().toLowerCase()
  return CATALOG.filter(
    (e) => (muscle === 'all' || e.muscles.includes(muscle)) && (q === '' || e.name.toLowerCase().includes(q)),
  )
}

// Sensible first weight when there is no history, loadable in the user's unit
export function defaultStartWeightG(e: Exercise, unit: WeightUnit = 'kg'): number {
  return Math.max(floorG(unit, e.equipment), roundToLoadable(defaultStartKgG(e), unit, e.equipment))
}

function defaultStartKgG(e: Exercise): number {
  switch (e.equipment) {
    case 'barbell':
      return e.id === 'deadlift' || e.id === 'sumo_deadlift' ? 40_000 : 20_000
    case 'dumbbell':
      return 6_000
    case 'cable':
      return 10_000
    case 'machine':
      return 20_000
    case 'bodyweight':
      return 0
  }
}

// A barbell can't go below the empty bar (20 kg / 45 lb); everything else can go to zero
export function floorFor(e: Exercise, unit: WeightUnit = 'kg'): number {
  return floorG(unit, e.equipment)
}

// Display name for any exercise key: catalog name, or a custom one ("x_cable_fly" → "Cable fly")
export function exerciseName(key: string): string {
  const found = BY_ID.get(key)
  if (found) return found.name
  if (key.startsWith('x_')) {
    const words = key.slice(2).replace(/_/g, ' ').trim()
    return words ? words[0]!.toUpperCase() + words.slice(1) : 'Exercise'
  }
  return key
}
