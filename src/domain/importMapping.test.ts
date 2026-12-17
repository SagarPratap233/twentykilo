import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'
import {
  applyMapping, cleanTable, customExerciseKey, detectKnownMapping, exerciseNames, headerSignature, mappingProblems,
  matchExercise, parseDate, parseWeightG, programFromImport, summarize, tableFromJson,
  type ExerciseChoices, type Mapping, type Table,
} from './importMapping'
import { formatWeight } from './units'

function fixture(name: string): Table {
  const text = readFileSync(join(process.cwd(), 'src/domain/__fixtures__/imports', name), 'utf8')
  const parsed = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true })
  const [headers = [], ...rows] = parsed.data
  return cleanTable(headers, rows)
}

// What the import screen does before the user confirms: match by name, keep unknowns as custom exercises
function autoChoices(table: Table, m: Mapping): ExerciseChoices {
  return Object.fromEntries(exerciseNames(table, m).map((n) => [n, matchExercise(n) ?? customExerciseKey(n)]))
}

function importFixture(name: string) {
  const table = fixture(name)
  const known = detectKnownMapping(table.headers)
  if (!known) throw new Error(`no mapping for ${name}`)
  return { table, ...known, ...applyMapping(table, known.mapping, autoChoices(table, known.mapping)) }
}

const kg = (g: number) => formatWeight(g, 'kg')
const lb = (g: number) => formatWeight(g, 'lb')

describe('Strong export', () => {
  const r = importFixture('strong.csv')
  it('is recognised without AI', () => expect(r.source).toBe('Strong'))
  it('has the same workouts, last working weights and best sets as the app', () => {
    const s = summarize(r.workouts)
    expect(s.workoutCount).toBe(3)
    const squat = s.exercises.find((e) => e.key === 'squat')!
    expect(kg(squat.lastWorkingG)).toBe('62.5 kg')
    expect(squat.sessions).toBe(3)
    const bench = s.exercises.find((e) => e.key === 'bench')!
    expect(kg(bench.bestSet.weightG)).toBe('42.5 kg')
    expect(bench.bestSet.reps).toBe(6)
    expect(r.problems).toEqual([])
  })
  it('keeps an unknown exercise under its own name', () => {
    expect(r.workouts.flatMap((w) => w.sets).some((s) => s.exerciseKey === 'x_cable_fly')).toBe(true)
  })
})

describe('Hevy export', () => {
  const r = importFixture('hevy.csv')
  it('reads pounds, month-name dates and skips warm-up sets', () => {
    expect(r.source).toBe('Hevy')
    expect(r.workouts).toHaveLength(3)
    const bench = summarize(r.workouts).exercises.find((e) => e.key === 'bench')!
    expect(lb(bench.lastWorkingG)).toBe('140 lb')
    expect(r.workouts[0]!.sets.filter((s) => s.exerciseKey === 'bench')).toHaveLength(2) // the 45 lb warm-up is gone
    expect(new Date(r.workouts[0]!.performedAt).getHours()).toBe(18)
  })
  it('treats an empty weight as bodyweight', () => {
    expect(r.workouts[1]!.sets.find((s) => s.exerciseKey === 'pullup')?.weightG).toBe(0)
  })
})

describe('StrongLifts export', () => {
  const r = importFixture('stronglifts.csv')
  it('reads one column per set', () => {
    expect(r.source).toBe('StrongLifts')
    const s = summarize(r.workouts)
    expect(s.workoutCount).toBe(3)
    expect(kg(s.exercises.find((e) => e.key === 'squat')!.lastWorkingG)).toBe('45 kg')
    expect(r.workouts[1]!.sets.filter((x) => x.exerciseKey === 'deadlift')).toHaveLength(1)
  })
})

describe('a home-made spreadsheet', () => {
  const table = fixture('spreadsheet.csv')
  // What import_mapping would return for it
  const mapping: Mapping = {
    layout: 'sets_in_one_row',
    columns: { date: 'Day', workout_name: null, exercise: 'Lift', weight: 'Kg', reps: 'Reps', sets: 'Sets', set_columns: [] },
    set_cell: 'reps',
    date_format: 'DD/MM/YYYY',
    unit: 'kg',
  }
  it('is not mistaken for a known app', () => expect(detectKnownMapping(table.headers)).toBeNull())
  it('imports with an AI-style mapping and lists unreadable rows with reasons', () => {
    expect(mappingProblems(mapping, table.headers)).toEqual([])
    const r = applyMapping(table, mapping, autoChoices(table, mapping))
    expect(r.workouts).toHaveLength(2)
    expect(r.workouts[0]!.sets).toHaveLength(6) // 3 squat + 3 bench
    expect(new Date(r.workouts[0]!.performedAt).getMonth()).toBe(11) // 5 December, not 12 May
    expect(r.problems.map((p) => p.row)).toEqual([6, 7])
    expect(r.problems[0]!.reason).toMatch(/date/)
    expect(r.problems[1]!.reason).toMatch(/sets/)
  })
  it('flags a mapping that names a column the file does not have', () => {
    expect(mappingProblems({ ...mapping, columns: { ...mapping.columns, reps: 'Repetitions' } }, table.headers)[0]).toMatch(/Repetitions/)
  })
})

describe('re-importing', () => {
  it('gives the same ids, so the same file adds nothing the second time', () => {
    expect(importFixture('strong.csv').workouts.map((w) => w.id)).toEqual(importFixture('strong.csv').workouts.map((w) => w.id))
    const ids = importFixture('strong.csv').workouts.map((w) => w.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  })
  it('recognises a second export from the same app by its headers, in any order', () => {
    const h = fixture('strong.csv').headers
    expect(headerSignature([...h].reverse())).toBe(headerSignature(h))
    expect(headerSignature(fixture('hevy.csv').headers)).not.toBe(headerSignature(h))
  })
})

describe('values', () => {
  it('reads common date styles', () => {
    expect(new Date(parseDate('2026-10-01 07:02:11', 'YYYY-MM-DD')!).getDate()).toBe(1)
    expect(new Date(parseDate('03/04/2026', 'MM/DD/YYYY')!).getMonth()).toBe(2)
    expect(new Date(parseDate('03/04/2026', 'DD/MM/YYYY')!).getMonth()).toBe(3)
    expect(parseDate('31/02/2026', 'DD/MM/YYYY')).toBeNull()
  })
  it('reads weights with units and commas', () => {
    expect(parseWeightG('62,5', 'kg')).toBe(62500)
    expect(formatWeight(parseWeightG('135 lbs', 'kg')!, 'lb')).toBe('135 lb')
    expect(parseWeightG('heavy', 'kg')).toBeNull()
  })
  it('reads JSON exports', () => {
    const t = tableFromJson({ workouts: [{ date: '2026-01-01', exercise: 'Squat', reps: 5 }, { date: '2026-01-02', exercise: 'Bench', weight: 40 }] })
    expect(t?.headers).toEqual(['date', 'exercise', 'reps', 'weight'])
    expect(t?.rows[1]).toEqual(['2026-01-02', 'Bench', '', '40'])
  })
  it('matches exercise names from other apps', () => {
    expect(matchExercise('Squat (Barbell)')).toBe('squat')
    expect(matchExercise('OHP')).toBe('ohp')
    expect(matchExercise('Zercher squat')).toBeNull()
  })
})

describe('program from an import', () => {
  it('carries on from the last weights and counts recent failures', () => {
    const r = importFixture('strong.csv')
    let n = 0
    const made = programFromImport(r.workouts, 'Strong', () => `id-${n++}`, 'kg')!
    expect(made.program.workouts.map((w) => w.name).sort()).toEqual(['Workout A', 'Workout B'])
    const a = made.program.workouts.find((w) => w.name === 'Workout A')!
    const squatSlot = a.slots.find((s) => s.exerciseId === 'squat')!
    const squatState = made.states.find((s) => s.slotId === squatSlot.id)!.state
    expect(kg(squatState.workingWeightG)).toBe('62.5 kg')
    expect(squatState.failStreak).toBe(2) // missed reps at 62.5 kg in both of the last two squat sessions
    // The custom cable fly isn't in the program (no equipment info), but is still in history
    expect(made.program.workouts.flatMap((w) => w.slots).some((s) => s.exerciseId.startsWith('x_'))).toBe(false)
  })
})
