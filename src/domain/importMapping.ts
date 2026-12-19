// Turns a table from another app's export into TwentyKilo workouts. Pure and deterministic:
// the same file always gives the same workout ids, so importing it twice adds nothing.
import { CATALOG, findExercise } from './catalog'
import { newSlot, programForUnit, type Program, type Slot } from './programs'
import type { ExerciseState } from './progression'
import { toGrams, type WeightUnit } from './units'
import { defaultMethod, type SetStructure } from './sets'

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
    // Exports that describe each set with its own columns, e.g. "Set 1 (Reps)", "Set 1 (KG)", "Set 1 (Time)".
    // The weight columns line up one-to-one with set_columns.
    set_weight_columns?: string[]
    set_time_columns?: string[]
    start_time?: string | null
    program_name?: string | null
  }
  set_cell: SetCell
  date_format: DateFormat
  unit: WeightUnit
  skip_when?: { column: string; equals: string } | null // e.g. Hevy warm-up sets
}

export type Table = { headers: string[]; rows: string[][] }
export type ImportedSet = { exerciseKey: string; weightG: number; reps: number; timed?: boolean } // timed: reps holds seconds
export type ImportedWorkout = { id: string; performedAt: string; name: string; program?: string; sets: ImportedSet[] }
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
  // The StrongLifts app's own export: "Set 1 (Reps)", "Set 1 (KG)", … and "Set 1 (Time)" for planks
  const repsCols = headers.filter((h) => /^set \d+ \(reps\)$/i.test(h.trim()))
  const weightCols = repsCols.map((c) => headers.find((h) => new RegExp(`^${c.trim().replace(/ \(reps\)$/i, '')} \\((kg|lbs?)\\)$`, 'i').test(h.trim())))
  const dateCol = headers.find((h) => /^date\b/i.test(h.trim()))
  if (dateCol && has('exercise') && repsCols.length > 0 && weightCols.every((c): c is string => c !== undefined)) {
    const starting = (text: string) => headers.find((h) => norm(h).startsWith(text)) ?? null
    return {
      source: 'StrongLifts',
      mapping: {
        layout: 'set_per_column',
        columns: {
          date: dateCol, workout_name: starting('workout name') ?? starting('workout'), exercise: exact('exercise'),
          weight: null, reps: null, sets: null, set_columns: repsCols, set_weight_columns: weightCols,
          set_time_columns: headers.filter((h) => /^set \d+ \(time\)$/i.test(h.trim())),
          start_time: starting('start time'), program_name: starting('program name'),
        },
        set_cell: 'reps',
        date_format: 'YYYY-MM-DD',
        unit: /\(lbs?\)/i.test(weightCols[0] ?? '') ? 'lb' : 'kg',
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
  const c = m.columns
  const missing = [
    c.date, c.exercise, c.workout_name, c.weight, c.reps, c.sets, c.start_time, c.program_name,
    ...c.set_columns, ...(c.set_weight_columns ?? []), ...(c.set_time_columns ?? []),
  ]
    .filter((c): c is string => typeof c === 'string')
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
  // InBody writes 20260131093000 (or 20260131): the same thing without the separators
  const v = value.trim().replace(/^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?$/, (_, y, m, d, h, min, s) => `${y}-${m}-${d}${h ? ` ${h}:${min}:${s ?? '00'}` : ''}`)
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?/i.exec(v)
  const half = time?.[4]?.toLowerCase()
  const hour = time ? (half ? (Number(time[1]) % 12) + (half === 'pm' ? 12 : 0) : Number(time[1])) : 12
  let y: number, m: number, d: number
  const named = /(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})/i.exec(v) ?? null
  const namedFirst = /([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(v) ?? null
  if (named && MONTHS.includes(named[2]!.toLowerCase())) {
    ;[d, m, y] = [Number(named[1]), MONTHS.indexOf(named[2]!.toLowerCase()) + 1, Number(named[3])]
  } else if (namedFirst && MONTHS.includes(namedFirst[1]!.toLowerCase())) {
    ;[m, d, y] = [MONTHS.indexOf(namedFirst[1]!.toLowerCase()) + 1, Number(namedFirst[2]), Number(namedFirst[3])]
  } else {
    const iso = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/.exec(v)
    const parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(v)
    if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    else if (parts) {
      const [a, b, c] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
      y = c < 100 ? 2000 + c : c
      ;[d, m] = format === 'MM/DD/YYYY' ? [b, a] : [a, b]
    } else return null
  }
  const date = new Date(y, m - 1, d, hour, time ? Number(time[2]) : 0, time?.[3] ? Number(time[3]) : 0)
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

// A negative weight means the machine or a band helped (assisted pull-ups). That isn't weight lifted, so
// those sets are kept under their own "Assisted …" exercise and never look like unassisted bodyweight sets.
function isAssisted(cell: string): boolean {
  return /^-\d/.test(cell.trim())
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
  'pullups': 'pullup', 'chinups': 'pullup', 'push up': 'pushup', 'pushups': 'pushup', 'push-ups': 'pushup', 'push ups': 'pushup',
  'plank': 'plank', 'planks': 'plank', 'ab wheel': 'ab_roller',
  'side raise': 'lateral_raise', 'lateral raises': 'lateral_raise', 'incline dumbbell bench': 'incline_db_press', 'seated row': 'cable_row',
  'bicep curl (dumbbell)': 'db_curl', 'dumbbell curls': 'db_curl', 'chest fly (dumbbell)': 'db_fly', 'dumbbell flyes': 'db_fly',
  'pullover (dumbbell)': 'db_pullover', 'shrug (dumbbell)': 'db_shrug', 'front raise (dumbbell)': 'front_raise',
  'reverse fly (dumbbell)': 'rear_delt_raise', 'rear delt fly': 'rear_delt_raise', 'reverse lunges': 'reverse_lunge',
  'skullcrusher (barbell)': 'skullcrusher', 'skullcrushers': 'skullcrusher', 'skull crusher': 'skullcrusher',
  'bench feet up': 'bench_feet_up', 'feet up bench press': 'bench_feet_up', 'bench press feet up': 'bench_feet_up',
  'triceps extension (cable)': 'triceps_ext', 'tricep extension': 'triceps_ext', 'ab pulldown': 'ab_pulldown', 'cable crunch': 'ab_pulldown',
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

export function applyMapping(table: Table, m: Mapping, choices: ExerciseChoices): { workouts: ImportedWorkout[]; problems: Problem[]; skippedRows: number; assistedSets: number } {
  const idx = (c: string | null) => (c === null ? -1 : table.headers.indexOf(c))
  const col = {
    date: idx(m.columns.date), name: idx(m.columns.workout_name), exercise: idx(m.columns.exercise),
    weight: idx(m.columns.weight), reps: idx(m.columns.reps), sets: idx(m.columns.sets),
    setCols: m.columns.set_columns.map(idx), setWeights: (m.columns.set_weight_columns ?? []).map(idx),
    setTimes: (m.columns.set_time_columns ?? []).map(idx), start: idx(m.columns.start_time ?? null), program: idx(m.columns.program_name ?? null),
    skip: m.skip_when ? idx(m.skip_when.column) : -1,
  }
  const problems: Problem[] = []
  let skippedRows = 0 // exercises the other app lists but nobody did
  let assistedSets = 0
  const groups = new Map<string, Omit<ImportedWorkout, 'id'>>()

  table.rows.forEach((row, i) => {
    const rowNo = i + 2
    const cell = (c: number) => (c >= 0 ? (row[c] ?? '') : '')
    if (m.skip_when && norm(cell(col.skip)) === norm(m.skip_when.equals)) return
    const exName = cell(col.exercise)
    if (!exName) return problems.push({ row: rowNo, reason: 'No exercise name' })
    const key = choices[exName]
    if (key === undefined) return problems.push({ row: rowNo, reason: `"${exName}" isn't matched to an exercise` })
    if (key === null) return // skipped on purpose
    const performedAt = parseDate(`${cell(col.date)} ${cell(col.start)}`, m.date_format)
    if (!performedAt) return problems.push({ row: rowNo, reason: `Can't read the date "${cell(col.date)}"` })

    const sets: ImportedSet[] = []
    const add = (weightCell: string, reps: number): boolean => {
      const assisted = isAssisted(weightCell)
      const weightG = assisted ? 0 : parseWeightG(weightCell, m.unit)
      if (weightG === null) return false
      if (assisted && reps > 0) assistedSets++
      sets.push({ exerciseKey: assisted ? customExerciseKey(`Assisted ${exName}`) : key, weightG, reps })
      return true
    }
    if (m.layout === 'set_per_column' && col.setWeights.length > 0) {
      for (const [i, c] of col.setCols.entries()) {
        const v = cell(c)
        if (!v) continue
        const reps = parseReps(v)
        const w = cell(col.setWeights[i] ?? -1)
        if (reps === null || !add(w, reps)) return problems.push({ row: rowNo, reason: `Can't read the set "${v} × ${w}"` })
      }
      for (const c of col.setTimes) {
        const v = cell(c)
        if (!v) continue
        const seconds = parseReps(v)
        if (seconds === null) return problems.push({ row: rowNo, reason: `Can't read the time "${v}"` })
        sets.push({ exerciseKey: key, weightG: 0, reps: seconds, timed: true })
      }
    } else if (m.layout === 'set_per_column') {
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
      const reps = parseReps(cell(col.reps))
      if (reps === null) return problems.push({ row: rowNo, reason: `Can't read the reps "${cell(col.reps)}"` })
      const count = m.layout === 'sets_in_one_row' ? parseReps(cell(col.sets)) : 1
      if (count === null || count < 1 || count > 20) return problems.push({ row: rowNo, reason: `Can't read the sets "${cell(col.sets)}"` })
      for (let s = 0; s < count; s++) {
        if (!add(cell(col.weight), reps)) return problems.push({ row: rowNo, reason: `Can't read the weight "${cell(col.weight)}"` })
      }
    }
    const done = sets.filter((s) => s.reps > 0) // 0 reps = planned but not done
    if (done.length === 0) {
      if (sets.length > 0) skippedRows++
      return
    }
    const name = cell(col.name) || 'Workout'
    // A workout is one name on one date-time (StrongLifts has dates only, so one per day)
    const groupKey = `${performedAt}|${name}`
    const g = groups.get(groupKey) ?? { performedAt, name: name.slice(0, 60), ...(cell(col.program) ? { program: cell(col.program) } : {}), sets: [] }
    g.sets.push(...done)
    groups.set(groupKey, g)
  })

  const workouts = [...groups.values()]
    .map((g) => ({ ...g, sets: g.sets.slice(0, 200), id: workoutId(g.performedAt, g.name, g.sets) }))
    .sort((a, b) => a.performedAt.localeCompare(b.performedAt))
  return { workouts, problems, skippedRows, assistedSets }
}

// Deterministic UUID-shaped id from what the workout is, so a re-import collides instead of duplicating
export function workoutId(performedAt: string, name: string, sets: ImportedSet[]): string {
  return stableId(`${performedAt.slice(0, 16)}|${norm(name)}|${sets.map((s) => `${s.exerciseKey}:${s.weightG}:${s.reps}${s.timed ? 's' : ''}`).join(',')}`)
}

// The same text always gives the same UUID
export function stableId(text: string): string {
  const h = hash(text)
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
  exercises: { key: string; sessions: number; lastWorkingG: number; bestSet: { weightG: number; reps: number }; timed: boolean }[]
}

export function summarize(workouts: ImportedWorkout[]): ImportSummary {
  const byKey = new Map<string, ImportSummary['exercises'][number]>()
  for (const w of workouts) {
    const seen = new Set<string>()
    for (const s of w.sets) {
      const e = byKey.get(s.exerciseKey) ?? { key: s.exerciseKey, sessions: 0, lastWorkingG: 0, bestSet: { weightG: 0, reps: 0 }, timed: s.timed ?? false }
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

// One program workout per workout name, with each lift's last weight and how many sessions in a row it
// fell short (the failure count progression uses). If the file names its programs, only the latest one counts.
const RECENT_SESSIONS = 5

export function programFromImport(
  all: ImportedWorkout[], sourceLabel: string, newId: () => string, unit: WeightUnit,
): { program: Program; states: { slotId: string; state: ExerciseState }[] } | null {
  const currentProgram = all.at(-1)?.program
  const workouts = currentProgram ? all.filter((w) => w.program === currentProgram) : all
  const byName = new Map<string, ImportedWorkout[]>()
  for (const w of workouts) {
    const list = byName.get(w.name) ?? []
    byName.delete(w.name) // re-insert, so names run from least to most recently done
    byName.set(w.name, [...list, w])
  }
  const states: { slotId: string; state: ExerciseState }[] = []
  // Rotation order: the workout done longest ago is up next
  const programWorkouts = [...byName.entries()].slice(-7).map(([name, sessions]) => {
    const slots: Slot[] = []
    // An exercise skipped last time is still part of the workout: look at the last three sessions
    const keys = new Set(sessions.slice(-3).reverse().flatMap((w) => w.sets.map((s) => s.exerciseKey)))
    for (const key of keys) {
      const ex = findExercise(key)
      if (!ex || slots.length >= 15) continue // custom exercises stay in history only
      const recent = sessions.map((w) => w.sets.filter((s) => s.exerciseKey === key)).filter((s) => s.length > 0).slice(-RECENT_SESSIONS)
      const workingG = Math.max(...recent.at(-1)!.map((s) => s.weightG))
      const slot: Slot = { ...newSlot(ex, 'both', newId(), workingG), structure: structureFrom(recent) }
      slot.progression = { ...slot.progression, method: ex.incrementG === 0 ? 'manual' : defaultMethod(slot.structure.kind) }
      slots.push(slot)
      states.push({ slotId: slot.id, state: { workingWeightG: workingG, failStreak: failStreak(workouts, key, workingG, slot.structure) } })
    }
    return { id: newId(), name: name.slice(0, 60), weekday: null, slots }
  }).filter((w) => w.slots.length > 0)
  if (programWorkouts.length === 0) return null
  const program: Program = {
    id: newId(),
    name: (currentProgram ?? `Imported from ${sourceLabel}`).slice(0, 60),
    goal: 'both',
    schedule: 'rotation',
    daysPerWeek: Math.min(7, Math.max(2, programWorkouts.length)),
    workouts: programWorkouts,
  }
  return { program: programForUnit(program, unit), states }
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)))

// The most common value; on a tie the larger one (one bad day doesn't lower the target)
function usual(values: number[]): number {
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 1
}

// How the sets are laid out, read from recent sessions of one exercise (oldest first)
function structureFrom(recent: ImportedSet[][]): SetStructure {
  const last = recent.at(-1)!
  const count = Math.max(...recent.map((s) => s.length))
  if (last.every((s) => s.timed)) return { kind: 'timed', sets: clamp(count, 1, 10), seconds: clamp(usual(last.map((s) => s.reps)), 5, 600) }

  // The newest session with more than one weight shows the pattern (a top set alone can't)
  // (bodyweight-only work has no weights to lay out)
  const shaped = last.every((s) => s.weightG === 0) ? undefined : [...recent].reverse().find((s) => new Set(s.map((x) => x.weightG)).size > 1)
  const firstReps = usual(recent.map((s) => s[0]!.reps))
  if (shaped) {
    const [first, ...rest] = shaped.map((s) => s.weightG) as [number, ...number[]]
    const n = clamp(count, 2, 8)
    if (rest.every((g) => g === rest[0]) && first > rest[0]!) {
      return {
        kind: 'topBackoff', topReps: clamp(firstReps, 1, 30), backoffSets: clamp(count - 1, 1, 8),
        backoffReps: clamp(usual(recent.flatMap((s) => s.slice(1).map((x) => x.reps))), 1, 30),
        backoffPercent: clamp((rest[0]! / first) * 100, 50, 99),
      }
    }
    if (shaped.every((s, i) => i === 0 || s.weightG >= shaped[i - 1]!.weightG)) {
      const topReps = clamp(usual(recent.filter((s) => s.length === shaped.length).map((s) => s.at(-1)!.reps)), 1, 30)
      const heaviest = shaped.at(-1)!.weightG
      return {
        kind: 'ascending', sets: n, topReps, repStep: clamp((firstReps - topReps) / (n - 1), 0, 10),
        stepPercent: Math.min(clamp(((1 - first / heaviest) * 100) / (n - 1), 1, 30), Math.floor(60 / (n - 1))),
      }
    }
  }
  const workingG = Math.max(...last.map((s) => s.weightG))
  const atWeight = recent.map((s) => s.filter((x) => x.weightG === workingG)).filter((s) => s.length > 0)
  return { kind: 'straight', sets: clamp(Math.max(...atWeight.map((s) => s.length)), 1, 10), reps: clamp(Math.max(...atWeight.flat().map((s) => s.reps)), 1, 50) }
}

// Did this session miss its target? Same rule progression uses: a top set decides alone, else every set counts
function missed(sets: ImportedSet[], weightG: number, s: SetStructure): boolean {
  if (s.kind === 'topBackoff' || s.kind === 'ascending') return Math.max(...sets.filter((x) => x.weightG === weightG).map((x) => x.reps)) < s.topReps
  if (s.kind !== 'straight') return false
  const work = sets.filter((x) => x.weightG === weightG)
  return work.length < s.sets || work.some((x) => x.reps < s.reps)
}

// Consecutive most-recent sessions at this weight that missed (capped at 9, as in the DB)
function failStreak(workouts: ImportedWorkout[], key: string, weightG: number, structure: SetStructure): number {
  let streak = 0
  for (let i = workouts.length - 1; i >= 0; i--) {
    const sets = workouts[i]!.sets.filter((s) => s.exerciseKey === key)
    if (sets.length === 0) continue
    if (Math.max(...sets.map((s) => s.weightG)) !== weightG) break // a different weight: the streak ends
    if (!missed(sets, weightG, structure)) break
    streak++
  }
  return Math.min(9, streak)
}
