import { describe, it, expect } from 'vitest'
import { findExercise } from './catalog'
import { pickWorkout, programForUnit, suggestSlot, validateProgram, weeklySetsPerMuscle } from './programs'
import { formatWeight } from './units'
import { blankProgram, createFromTemplate, TEMPLATES, type Template } from './templates'

let counter = 0
const newId = () => `id-${counter++}`

function template(id: string): Template {
  const t = TEMPLATES.find((x) => x.id === id)
  if (!t) throw new Error(`no template ${id}`)
  return t
}

describe('templates', () => {
  it('every template is a valid program', () => {
    for (const t of TEMPLATES) expect(validateProgram(createFromTemplate(t, newId, {}))).toEqual([])
  })
  it('starts from your last working weight when you have one', () => {
    const p = createFromTemplate(template('full_body'), newId, { squat: 30000 })
    expect(p.workouts[0]?.slots[0]?.startWeightG).toBe(30000)
  })
  it('a blank program needs at least one exercise before saving', () => {
    expect(validateProgram(blankProgram(newId)).join(' ')).toContain('add 1 to 15 exercises')
  })
})

describe('pickWorkout', () => {
  it('rotation wraps around', () => {
    const p = createFromTemplate(template('full_body'), newId, {})
    expect(pickWorkout(p, 3, new Date(2026, 11, 14))).toEqual({ index: 1, scheduledToday: true })
  })
  const upperLower = createFromTemplate(template('upper_lower'), newId, {})
  it("weekdays: Monday gets Monday's workout", () => {
    expect(pickWorkout(upperLower, 0, new Date(2026, 11, 14))).toEqual({ index: 0, scheduledToday: true })
  })
  it('weekdays: a rest day shows the next scheduled workout', () => {
    expect(pickWorkout(upperLower, 0, new Date(2026, 11, 16))).toEqual({ index: 2, scheduledToday: false })
  })
  it('weekdays: wraps to next week', () => {
    expect(pickWorkout(upperLower, 0, new Date(2026, 11, 19))).toEqual({ index: 0, scheduledToday: false })
  })
})

describe('weeklySetsPerMuscle', () => {
  it('counts sets per muscle per week for a rotation', () => {
    // Squat 5 sets in both A and B, 3 sessions a week over 2 workouts = 1.5 of each workout per week
    expect(weeklySetsPerMuscle(createFromTemplate(template('full_body'), newId, {})).quads).toBe(15)
  })
})

describe('suggestSlot', () => {
  it('strength + barbell compound → 5×5 linear', () => {
    const squat = findExercise('squat')
    if (!squat) throw new Error('missing squat')
    const s = suggestSlot(squat, 'strength')
    expect(s.structure).toEqual({ kind: 'straight', sets: 5, reps: 5 })
    expect(s.progression.method).toBe('linear')
  })
  it('muscle + isolation → 10–15 rep range', () => {
    const curl = findExercise('barbell_curl')
    if (!curl) throw new Error('missing curl')
    expect(suggestSlot(curl, 'muscle').structure).toEqual({ kind: 'repRange', sets: 3, minReps: 10, maxReps: 15 })
  })
})

describe('programs in the user unit', () => {
  it('a kg template opened in lb uses 45 lb starts and 5 lb steps', () => {
    let n = 0
    const p = createFromTemplate(TEMPLATES[0]!, () => `id-${++n}`, {}, 'lb')
    const squat = p.workouts[0]!.slots[0]!
    expect(formatWeight(squat.startWeightG, 'lb')).toBe('45 lb')
    expect(formatWeight(squat.progression.incrementG, 'lb')).toBe('5 lb')
  })
  it('kg templates are unchanged in kg', () => {
    for (const t of TEMPLATES) {
      let n = 0
      const p = createFromTemplate(t, () => `id-${++n}`, {}, 'kg')
      expect(programForUnit(p, 'kg')).toEqual(p)
    }
  })
})
