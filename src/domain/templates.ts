import { defaultStartWeightG, findExercise } from './catalog'
import { newSlot, programForUnit, type Goal, type Program } from './programs'
import type { WeightUnit } from './units'
import type { SetStructure } from './sets'

type TemplateExercise = string | { id: string; structure: SetStructure }

export type Template = {
  id: string
  name: string
  description: string
  goal: Goal
  schedule: 'rotation' | 'weekdays'
  daysPerWeek: number
  workouts: { name: string; weekday: number | null; exercises: TemplateExercise[] }[]
}

// Standard program structures (not any one app's program). Users copy and edit them.
export const TEMPLATES: Template[] = [
  {
    id: 'full_body',
    name: 'Full Body A/B',
    description: '3 days a week, alternating two full-body workouts. Simple linear strength progression.',
    goal: 'strength',
    schedule: 'rotation',
    daysPerWeek: 3,
    workouts: [
      { name: 'A', weekday: null, exercises: ['squat', 'bench', 'row'] },
      { name: 'B', weekday: null, exercises: ['squat', 'ohp', { id: 'deadlift', structure: { kind: 'straight', sets: 1, reps: 5 } }] },
    ],
  },
  {
    id: 'strength_accessories',
    name: 'Strength + accessories',
    description: '3 rotating workouts: a heavy top set with back-offs, then accessories in rep ranges.',
    goal: 'both',
    schedule: 'rotation',
    daysPerWeek: 3,
    workouts: [
      { name: 'A', weekday: null, exercises: ['squat', 'bench', 'row', 'barbell_curl', 'plank'] },
      { name: 'B', weekday: null, exercises: ['deadlift', 'incline_bench', 'lat_pulldown', 'triceps_pushdown'] },
      { name: 'C', weekday: null, exercises: ['front_squat', 'ohp', 'cable_row', 'lateral_raise'] },
    ],
  },
  {
    id: 'upper_lower',
    name: 'Upper / Lower',
    description: '4 days: Mon, Tue, Thu, Fri. Each muscle trained twice a week.',
    goal: 'both',
    schedule: 'weekdays',
    daysPerWeek: 4,
    workouts: [
      { name: 'Upper 1', weekday: 1, exercises: ['bench', 'row', 'ohp', 'lat_pulldown', 'barbell_curl'] },
      { name: 'Lower 1', weekday: 2, exercises: ['squat', 'rdl', 'leg_press', 'calf_raise'] },
      { name: 'Upper 2', weekday: 4, exercises: ['incline_bench', 'pullup', 'db_press', 'cable_row', 'lateral_raise'] },
      { name: 'Lower 2', weekday: 5, exercises: ['deadlift', 'front_squat', 'lunge', 'leg_curl'] },
    ],
  },
  {
    id: 'ppl',
    name: 'Push / Pull / Legs',
    description: 'Rotating push, pull and leg days. Run it 3 days a week, or 6 for twice per muscle.',
    goal: 'muscle',
    schedule: 'rotation',
    daysPerWeek: 6,
    workouts: [
      { name: 'Push', weekday: null, exercises: ['bench', 'ohp', 'incline_db_press', 'lateral_raise', 'triceps_pushdown'] },
      { name: 'Pull', weekday: null, exercises: ['row', 'pullup', 'cable_row', 'face_pull', 'barbell_curl'] },
      { name: 'Legs', weekday: null, exercises: ['squat', 'rdl', 'leg_press', 'leg_curl', 'calf_raise'] },
    ],
  },
]

// lastWeightsG: your most recent working weight per exercise, so a new program starts where you are
export function createFromTemplate(t: Template, newId: () => string, lastWeightsG: Record<string, number>, unit: WeightUnit = 'kg'): Program {
  const program: Program = {
    id: newId(),
    name: t.name,
    goal: t.goal,
    schedule: t.schedule,
    daysPerWeek: t.daysPerWeek,
    workouts: t.workouts.map((w) => ({
      id: newId(),
      name: w.name,
      weekday: w.weekday,
      slots: w.exercises.map((item) => {
        const exerciseId = typeof item === 'string' ? item : item.id
        const ex = findExercise(exerciseId)
        if (!ex) throw new Error(`Template uses unknown exercise "${exerciseId}"`)
        const slot = newSlot(ex, t.goal, newId(), lastWeightsG[ex.id] ?? defaultStartWeightG(ex, unit))
        return typeof item === 'string' ? slot : { ...slot, structure: item.structure }
      }),
    })),
  }
  return programForUnit(program, unit)
}

export function blankProgram(newId: () => string): Program {
  return {
    id: newId(),
    name: 'My program',
    goal: 'both',
    schedule: 'rotation',
    daysPerWeek: 3,
    workouts: [{ id: newId(), name: 'A', weekday: null, slots: [] }],
  }
}
