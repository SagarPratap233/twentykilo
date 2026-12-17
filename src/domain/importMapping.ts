// Turns a table from another app's export into TwentyKilo workouts. Pure and deterministic:
// the same file always gives the same workout ids, so importing it twice adds nothing.
import { CATALOG, findExercise } from './catalog'
import { newSlot, programForUnit, type Program, type Slot } from './programs'
import type { ExerciseState } from './progression'
import { toGrams, type WeightUnit } from './units'

export type Layout = 'one_set_per_row' | 'sets_in_one_row' | 'set_per_column'
export type DateFormat = 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'DD-MM-YYYY' | 'DD.MM.YYYY'
export type SetCell = 'reps' | 'weight_x_reps' | 'reps_x_weight'

// Same shape as the ai-parse import_mapping output (minus its exercise matches)
export type Mapping = {
  layout: Layout
  columns: {
    date: string
    workout_name: string | null
    exercise: string
    weight: string | null
    reps: string | null
    sets: string | null
    set_columns: string[]
  }
  set_cell: SetCell
  date_format: DateFormat
  unit: WeightUnit
  skip_when?: { column: string; equals: string } | null // e.g. Hevy warm-up sets
}

export type Table = { headers: string[]; rows: string[][] }
export type ImportedSet = { exerciseKey: string; weightG: number; reps: number }
export type ImportedWorkout = { id: string; performedAt: string; name: string; sets: ImportedSet[] }
export type Problem = { row: number; reason: string } // row is 1-based, counting the header as row 1

// ---- Table helpers ----

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

// Identifies "the same kind of export" regardless of column order or case
export function headerSignature(headers: string[]): string {
  return hash([...headers].map(norm).filter(Boolean).sort().join('|')).slice(0, 16)
}

// Drops empty rows and trims cells; rows shorter than the header are padded
export function cleanTable(headers: string[], rows: unknown[][]): Table {
  const h = headers.map((x) => String(x ?? '').trim())
  const r = rows
    .map((row) => h.map((_, i) => String(row[i] ?? '').trim()))
    .filter((row) => row.some((c) => c !== ''))
  return { headers: h, rows: r }
}

// JSON exports: an array of objects (or { workouts: [...] }-style wrappers holding one)
export function tableFromJson(value: unknown): Table | null {
  const arr = Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? Object.values(value).find((v) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object')
      : null
  if (!Array.isArray(arr) || arr.length === 0) return null
  const headers: string[] = []
  for (const item of arr) {
    if (item && typeof item === 'object') for (const k of Object.keys(item)) if (!headers.includes(k)) headers.push(k)
  }
  if (headers.length === 0) return null
  return cleanTable(headers, arr.map((item) => headers.map((k) => (item as Record<string, unknown>)[k] ?? '')))
}

// ---- Known exports: no AI needed ----

export function detectKnownMapping(headers: string[]): { source: string; mapping: Mapping } | null {
  const has = (...names: string[]) => names.every((n) => headers.some((h) => norm(h) === n))
  const exact = (name: string) => headers.find((h) => norm(h) === name) ?? name
  if (has('date', 'workout name', 'exercise name', 'weight', 'reps')) {
    return {
      source: 'Strong',
      mapping: {
        layout: 'one_set_per_row',
        columns: { date: exact('date'), workout_name: exact('workout name'), exercise: exact('exercise name'), weight: exact('weight'), reps: exact('reps'), sets: null, set_columns: [] },
        set_cell: 'reps',
        date_format: 'YYYY-MM-DD',
        unit: headers.some((h) => /lb/i.test(h)) ? 'lb' : 'kg',
      },
    }
  }
  if (has('title', 'start_time', 'exercise_title', 'reps') && headers.some((h) => /^weight_(kg|lbs)$/i.test(h.trim()))) {
    const weight = headers.find((h) => /^weight_(kg|lbs)$/i.test(h.trim())) as string
    return {
      source: 'Hevy',
      mapping: {
        layout: 'one_set_per_row',
        columns: { date: exact('start_time'), workout_name: exact('title'), exercise: exact('exercise_title'), weight, reps: exact('reps'), sets: null, set_columns: [] },
        set_cell: 'reps',
        date_format: 'DD/MM/YYYY', // Hevy writes "15 Jan 2024, 18:30": month names are read whatever this says
        unit: /lbs/i.test(weight) ? 'lb' : 'kg',
        skip_when: headers.some((h) => norm(h) === 'set_type') ? { column: exact('set_type'), equals: 'warmup' } : null,
      },
    }
  }
  const setCols = headers.filter((h) => /^set ?\d+$/i.test(h.trim()))
  if (has('date', 'workout', 'exercise') && setCols.length > 0) {
    return {
      source: 'StrongLifts',
      mapping: {
        layout: 'set_per_column',
        columns: { date: exact('date'), workout_name: exact('workout'), exercise: exact('exercise'), weight: headers.find((h) => /^weight/i.test(h.trim())) ?? null, reps: null, sets: null, set_columns: setCols },
        set_cell: headers.some((h) => /^weight/i.test(h.trim())) ? 'reps' : 'weight_x_reps',
        date_format: 'YYYY-MM-DD',
        unit: headers.some((h) => /\(lb|lbs\)/i.test(h)) ? 'lb' : 'kg',
      },
    }
  }
  return null
}

// Every column a mapping names must exist in the file (an AI mapping is checked before use)
export function mappingProblems(m: Mapping, headers: string[]): string[] {
  const missing = [m.columns.date, m.columns.exercise, m.columns.workout_name, m.columns.weight, m.columns.reps, m.columns.sets, ...m.columns.set_columns]
    .filter((c): c is string => c !== null)
    .filter((c) => !headers.includes(c))
  const out = missing.map((c) => `Column "${c}" isn't in the file.`)
  if (m.layout === 'set_per_column' && m.columns.set_columns.length === 0) out.push('Pick the per-set columns.')
  if (m.layout !== 'set_per_column' && !m.columns.reps) out.push('Pick the reps column.')
  if (m.layout === 'sets_in_one_row' && !m.columns.sets) out.push('Pick the sets column.')
  return out
}

// ---- Values ----

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

// A date (and time, if present) as an ISO string in local time; null if it can't be read
export function parseDate(value: string, format: DateFormat): string | null {
  const v = value.trim()
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(v)
  let y: number, m: number, d: number
  const named = /(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})/i.exec(v) ?? null
  const namedFirst = /([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(v) ?? null
  if (named && MONTHS.includes(named[2]!.toLowerCase())) {
    ;[d, m, y] = [Number(named[1]), MONTHS.indexOf(named[2]!.toLowerCase()) + 1, Number(named[3])]
  } else if (namedFirst && MONTHS.includes(namedFirst[1]!.toLowerCase())) {
    ;[m, d, y] = [MONTHS.indexOf(namedFirst[1]!.toLowerCase()) + 1, Number(namedFirst[2]), Number(namedFirst[3])]
  } else {
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v)
    const parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(v)
    if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    else if (parts) {
      const [a, b, c] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
      y = c < 100 ? 2000 + c : c
      ;[d, m] = format === 'MM/DD/YYYY' ? [b, a] : [a, b]
    } else return null
  }
  const date = new Date(y, m - 1, d, time ? Number(time[1]) : 12, time ? Number(time[2]) : 0, time?.[3] ? Number(time[3]) : 0)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
  if (y < 1990 || date.getTime() > Date.now() + 86_400_000) return null
  return date.toISOString()
}

// "60", "60 kg", "132,5" → grams; empty → 0 (bodyweight); null if unreadable
export function parseWeightG(cell: string, unit: WeightUnit): number | null {
  const v = cell.trim().toLowerCase()
  if (v === '' || v === '-' || v === 'bw' || v === 'bodyweight') return 0
  const m = /^(-?\d+(?:[.,]\d+)?)\s*(kg|kgs|lb|lbs)?$/.exec(v)
  if (!m) return null
  const n = Number(m[1]!.replace(',', '.'))
  const u: WeightUnit = m[2]?.startsWith('lb') ? 'lb' : m[2]?.startsWith('kg') ? 'kg' : unit
  if (!Number.isFinite(n) || n < 0 || n > (u === 'kg' ? 500 : 1100)) return null
  return toGrams(n, u)
}

function parseReps(cell: string): number | null {
  const v = cell.trim()
  if (!/^\d{1,3}$/.test(v)) return null
  const n = Number(v)
  return n <= 600 ? n : null
}

// "60x5", "60 kg × 5", "5x60" → weight and reps
function parseSetCell(cell: string, kind: SetCell, unit: WeightUnit): { weightG: number; reps: number } | null {
  const parts = cell.split(/\s*[x×*]\s*/i)
  if (parts.length !== 2) return null
  const [w, r] = kind === 'weight_x_reps' ? [parts[0]!, parts[1]!] : [parts[1]!, parts[0]!]
  const weightG = parseWeightG(w, unit)
  const reps = parseReps(r)
  return weightG === null || reps === null ? null : { weightG, reps }
}

// ---- Exercises ----

const ALIASES: Record<string, string> = {
  'back squat': 'squat', 'barbell squat': 'squat', 'squat (barbell)': 'squat', 'high bar squat': 'squat', 'low bar squat': 'squat',
  'front squat (barbell)': 'front_squat',
  'bench press (barbell)': 'bench', 'barbell bench press': 'bench', 'flat bench press': 'bench', 'bench': 'bench',
  'incline bench press (barbell)': 'incline_bench', 'incline barbell bench press': 'incline_bench',
  'overhead press (barbell)': 'ohp', 'ohp': 'ohp', 'military press': 'ohp', 'press': 'ohp', 'standing press': 'ohp', 'shoulder press (barbell)': 'ohp', 'strict press': 'ohp',
  'bent over row (barbell)': 'row', 'barbell row': 'row', 'bent over row': 'row', 'pendlay row': 'row', 'row': 'row',
  'deadlift (barbell)': 'deadlift', 'conventional deadlift': 'deadlift', 'barbell deadlift': 'deadlift',
  'sumo deadlift (barbell)': 'sumo_deadlift',
  'romanian deadlift (barbell)': 'rdl', 'romanian deadlift': 'rdl', 'rdl': 'rdl', 'stiff leg deadlift': 'rdl', 'stiff-legged deadlift': 'rdl',
  'hip thrust (barbell)': 'hip_thrust', 'barbell hip thrust': 'hip_thrust',
  'lunge (barbell)': 'lunge',
  'bicep curl (barbell)': 'barbell_curl', 'barbell curl': 'barbell_curl', 'biceps curl (barbell)': 'barbell_curl',
  'shrug (barbell)': 'shrug',
  'shoulder press (dumbbell)': 'db_press', 'seated dumbbell press': 'db_press', 'dumbbell shoulder press': 'db_press',
  'incline bench press (dumbbell)': 'incline_db_press', 'incline dumbbell bench press': 'incline_db_press',
  'bent over one arm row (dumbbell)': 'db_row', 'dumbbell row': 'db_row', 'one arm dumbbell row': 'db_row',
  'bulgarian split squat': 'split_squat', 'split squat (dumbbell)': 'split_squat',
  'hammer curl (dumbbell)': 'hammer_curl',
  'triceps extension (dumbbell)': 'db_triceps_ext', 'overhead triceps extension (dumbbell)': 'db_triceps_ext',
  'lateral raise (dumbbell)': 'lateral_raise', 'dumbbell lateral raise': 'lateral_raise', 'side lateral raise': 'lateral_raise',
  'lat pulldown (cable)': 'lat_pulldown', 'lat pulldown': 'lat_pulldown', 'lat pull down': 'lat_pulldown',
  'seated row (cable)': 'cable_row', 'seated cable row': 'cable_row', 'cable row': 'cable_row',
  'triceps pushdown (cable - straight bar)': 'triceps_pushdown', 'triceps pushdown': 'triceps_pushdown', 'tricep pushdown': 'triceps_pushdown',
  'face pull (cable)': 'face_pull',
  'leg press (machine)': 'leg_press', 'leg press': 'leg_press',
  'lying leg curl (machine)': 'leg_curl', 'seated leg curl (machine)': 'leg_curl', 'leg curl (machine)': 'leg_curl',
  'leg extension (machine)': 'leg_extension',
  'standing calf raise (machine)': 'calf_raise', 'calf raise': 'calf_raise',
  'pull up': 'pullup', 'pull-up': 'pullup', 'pull ups': 'pullup', 'chin up': 'pullup',
  'bench dip': 'dips', 'dips': 'dips', 'triceps dip': 'dips',
  'plank': 'plank', 'ab wheel': 'ab_roller',
}

// Exact name, id or alias; null when unsure (then the AI suggests, and the user confirms)
export function matchExercise(name: string): string | null {
  const n = norm(name)
  if (!n) return null
  const byName = CATALOG.find((e) => norm(e.name) === n || e.id === n.replace(/[\s-]+/g, '_'))
  if (byName) return byName.id
  return ALIASES[n] ?? null
}

// A custom exercise keeps its own name in history: "Cable fly" → "x_cable_fly"
export function customExerciseKey(name: string): string {
  const slug = norm(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 38)
  return `x_${slug || 'exercise'}`
}

// ---- Apply ----

export type ExerciseChoices = Record<string, string | null> // exercise name in the file → key, or null to skip

export function exerciseNames(table: Table, m: Mapping): string[] {
  const col = table.headers.indexOf(m.columns.exercise)
  if (col < 0) return []
  return [...new Set(table.rows.map((r) => r[col] ?? '').filter(Boolean))]
}

export function applyMapping(table: Table, m: Mapping, choices: ExerciseChoices): { workouts: ImportedWorkout[]; problems: Problem[] } {
  const idx = (c: string | null) => (c === null ? -1 : table.headers.indexOf(c))
  const col = {
    date: idx(m.columns.date), name: idx(m.columns.workout_name), exercise: idx(m.columns.exercise),
    weight: idx(m.columns.weight), reps: idx(m.columns.reps), sets: idx(m.columns.sets),
    setCols: m.columns.set_columns.map(idx), skip: m.skip_when ? idx(m.skip_when.column) : -1,
  }
  const problems: Problem[] = []
  const groups = new Map<string, { performedAt: string; name: string; sets: ImportedSet[] }>()

  table.rows.forEach((row, i) => {
    const rowNo = i + 2
    const cell = (c: number) => (c >= 0 ? (row[c] ?? '') : '')
    if (m.skip_when && norm(cell(col.skip)) === norm(m.skip_when.equals)) return
    const exName = cell(col.exercise)
    if (!exName) return problems.push({ row: rowNo, reason: 'No exercise name' })
    const key = choices[exName]
    if (key === undefined) return problems.push({ row: rowNo, reason: `"${exName}" isn't matched to an exercise` })
    if (key === null) return // skipped on purpose
    const performedAt = parseDate(cell(col.date), m.date_format)
    if (!performedAt) return problems.push({ row: rowNo, reason: `Can't read the date "${cell(col.date)}"` })

    const sets: ImportedSet[] = []
    if (m.layout === 'set_per_column') {
      const rowWeight = col.weight >= 0 ? parseWeightG(cell(col.weight), m.unit) : null
      for (const c of col.setCols) {
        const v = cell(c)
        if (!v) continue
        if (m.set_cell === 'reps') {
          const reps = parseReps(v)
          if (reps === null || rowWeight === null) return problems.push({ row: rowNo, reason: `Can't read the set "${v}"` })
          sets.push({ exerciseKey: key, weightG: rowWeight, reps })
        } else {
          const s = parseSetCell(v, m.set_cell, m.unit)
          if (!s) return problems.push({ row: rowNo, reason: `Can't read the set "${v}"` })
          sets.push({ exerciseKey: key, ...s })
        }
      }
    } else {
      const weightG = col.weight >= 0 ? parseWeightG(cell(col.weight), m.unit) : 0
      const reps = parseReps(cell(col.reps))
      if (weightG === null) return problems.push({ row: rowNo, reason: `Can't read the weight "${cell(col.weight)}"` })
      if (reps === null) return problems.push({ row: rowNo, reason: `Can't read the reps "${cell(col.reps)}"` })
      const count = m.layout === 'sets_in_one_row' ? parseReps(cell(col.sets)) : 1
      if (count === null || count < 1 || count > 20) return problems.push({ row: rowNo, reason: `Can't read the sets "${cell(col.sets)}"` })
      for (let s = 0; s < count; s++) sets.push({ exerciseKey: key, weightG, reps })
    }
    if (sets.length === 0) return
    const name = cell(col.name) || 'Workout'
    // A workout is one name on one date-time (StrongLifts has dates only, so one per day)
    const groupKey = `${performedAt}|${name}`
    const g = groups.get(groupKey) ?? { performedAt, name: name.slice(0, 60), sets: [] }
    g.sets.push(...sets)
    groups.set(groupKey, g)
  })

  const workouts = [...groups.values()]
    .map((g) => ({ ...g, sets: g.sets.slice(0, 200), id: workoutId(g.performedAt, g.name, g.sets) }))
    .sort((a, b) => a.performedAt.localeCompare(b.performedAt))
  return { workouts, problems }
}

// Deterministic UUID-shaped id from what the workout is, so a re-import collides instead of duplicating
export function workoutId(performedAt: string, name: string, sets: ImportedSet[]): string {
  const h = hash(`${performedAt.slice(0, 16)}|${norm(name)}|${sets.map((s) => `${s.exerciseKey}:${s.weightG}:${s.reps}`).join(',')}`)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(12, 15)}-8${h.slice(15, 18)}-${h.slice(18, 30)}`
}

// 128-bit FNV-1a-style hash as 32 hex chars (not cryptographic; only needs to be stable and spread out)
function hash(text: string): string {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
  return seeds
    .map((seed) => {
      let h = seed >>> 0
      for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i)
        h = Math.imul(h, 0x01000193) >>> 0
        h = (h ^ (h >>> 13)) >>> 0
      }
      return h.toString(16).padStart(8, '0')
    })
    .join('')
}

// ---- Summary for the preview screen ----

export type ImportSummary = {
  workoutCount: number
  firstDate: string | null
  lastDate: string | null
  exercises: { key: string; sessions: number; lastWorkingG: number; bestSet: { weightG: number; reps: number } }[]
}

export function summarize(workouts: ImportedWorkout[]): ImportSummary {
  const byKey = new Map<string, ImportSummary['exercises'][number]>()
  for (const w of workouts) {
    const seen = new Set<string>()
    for (const s of w.sets) {
      const e = byKey.get(s.exerciseKey) ?? { key: s.exerciseKey, sessions: 0, lastWorkingG: 0, bestSet: { weightG: 0, reps: 0 } }
      if (!seen.has(s.exerciseKey)) {
        e.sessions++
        seen.add(s.exerciseKey)
        e.lastWorkingG = Math.max(...w.sets.filter((x) => x.exerciseKey === s.exerciseKey).map((x) => x.weightG))
      }
      if (s.weightG > e.bestSet.weightG || (s.weightG === e.bestSet.weightG && s.reps > e.bestSet.reps)) e.bestSet = { weightG: s.weightG, reps: s.reps }
      byKey.set(s.exerciseKey, e)
    }
  }
  return {
    workoutCount: workouts.length,
    firstDate: workouts[0]?.performedAt ?? null,
    lastDate: workouts.at(-1)?.performedAt ?? null,
    exercises: [...byKey.values()].sort((a, b) => b.sessions - a.sessions),
  }
}

// ---- A program to carry on from ----

// One program workout per workout name (from its latest session), with each lift's last weight and
// how many sessions in a row it fell short of its usual reps (the failure count progression uses).
export function programFromImport(
  workouts: ImportedWorkout[], sourceLabel: string, newId: () => string, unit: WeightUnit,
): { program: Program; states: { slotId: string; state: ExerciseState }[] } | null {
  const latestByName = new Map<string, ImportedWorkout>()
  for (const w of workouts) latestByName.set(w.name, w) // oldest first, so the last one wins
  const states: { slotId: string; state: ExerciseState }[] = []
  const programWorkouts = [...latestByName.values()].slice(-7).map((w) => {
    const slots: Slot[] = []
    for (const key of [...new Set(w.sets.map((s) => s.exerciseKey))]) {
      const ex = findExercise(key)
      if (!ex) continue // custom exercises stay in history only
      const mine = w.sets.filter((s) => s.exerciseKey === key)
      const workingG = Math.max(...mine.map((s) => s.weightG))
      const workSets = mine.filter((s) => s.weightG === workingG)
      const reps = Math.max(...workSets.map((s) => s.reps))
      const slot = newSlot(ex, 'both', newId(), workingG)
      const structured: Slot =
        ex.id === 'plank' ? slot : { ...slot, structure: { kind: 'straight', sets: Math.min(10, workSets.length), reps: Math.min(50, Math.max(1, reps)) } }
      slots.push(structured)
      states.push({ slotId: structured.id, state: { workingWeightG: workingG, failStreak: failStreak(workouts, key, workingG, reps) } })
    }
    return { id: newId(), name: w.name.slice(0, 60), weekday: null, slots }
  }).filter((w) => w.slots.length > 0)
  if (programWorkouts.length === 0) return null
  const program: Program = {
    id: newId(),
    name: `Imported from ${sourceLabel}`.slice(0, 60),
    goal: 'both',
    schedule: 'rotation',
    daysPerWeek: Math.min(7, Math.max(2, programWorkouts.length)),
    workouts: programWorkouts,
  }
  return { program: programForUnit(program, unit), states }
}

// Consecutive most-recent sessions at this weight where some set missed the target reps (capped at 9, as in the DB)
function failStreak(workouts: ImportedWorkout[], key: string, weightG: number, targetReps: number): number {
  let streak = 0
  for (let i = workouts.length - 1; i >= 0; i--) {
    const sets = workouts[i]!.sets.filter((s) => s.exerciseKey === key && s.weightG === weightG)
    if (sets.length === 0) {
      if (workouts[i]!.sets.some((s) => s.exerciseKey === key)) break // a different weight: the streak ends
      continue
    }
    if (sets.some((s) => s.reps < targetReps)) streak++
    else break
  }
  return Math.min(9, streak)
}
