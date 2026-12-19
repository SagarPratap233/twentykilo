import { supabase } from './supabase'
import { cleanTable, tableFromJson, type ImportedWorkout, type Mapping, type Table } from '../domain/importMapping'
import type { ExerciseState } from '../domain/progression'
import { saveProgram } from './programs'
import type { Program } from '../domain/programs'

export const MAX_FILE_BYTES = 10 * 1024 * 1024

// What a picked file turned into: a table to map, or pages (photos/PDF) for AI reading
export type ReadFile = { kind: 'table'; table: Table } | { kind: 'pages'; files: File[] }

// Parsing happens on the phone; the big parsers load only when someone imports
export async function readImportFile(file: File): Promise<ReadFile> {
  if (file.size > MAX_FILE_BYTES) throw new Error('That file is over 10 MB. Export a shorter date range and try again.')
  const name = file.name.toLowerCase()
  if (file.type.startsWith('image/') || file.type === 'application/pdf' || /\.(pdf|jpe?g|png|webp|heic)$/.test(name)) {
    return { kind: 'pages', files: [file] }
  }
  if (/\.(xlsx|xls|ods)$/.test(name)) {
    const XLSX = await import('xlsx')
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, dateNF: 'yyyy-mm-dd' }) // otherwise 1 Feb reads as 2/1/26
    const sheet = book.Sheets[book.SheetNames[0] ?? '']
    if (!sheet) throw new Error('That spreadsheet is empty.')
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '' })
    const [headers = [], ...rest] = rows
    return { kind: 'table', table: cleanTable(headers.map(String), rest) }
  }
  const text = await file.text()
  if (/\.json$/.test(name) || /^\s*[[{]/.test(text)) {
    try {
      const table = tableFromJson(JSON.parse(text))
      if (table) return { kind: 'table', table }
    } catch {
      // not JSON after all: try it as delimited text below
    }
  }
  const Papa = (await import('papaparse')).default
  const parsed = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true }) // detects comma, tab, semicolon
  const [headers = [], ...rows] = parsed.data
  if (headers.length < 2) throw new Error("Couldn't find columns in that file. Export it as CSV or a spreadsheet, or import a photo of it.")
  return { kind: 'table', table: cleanTable(headers, rows) }
}

export async function loadSavedMapping(signature: string): Promise<{ source: string; mapping: Mapping } | null> {
  const { data, error } = await supabase.from('saved_mappings').select('source_label, mapping').eq('header_signature', signature).maybeSingle()
  if (error) throw error
  const row = data as { source_label: string; mapping: Mapping } | null
  return row ? { source: row.source_label, mapping: row.mapping } : null
}

export async function saveMapping(userId: string, signature: string, source: string, mapping: Mapping): Promise<void> {
  const { error } = await supabase.from('saved_mappings').upsert({
    user_id: userId, header_signature: signature, source_label: source.slice(0, 60), mapping, updated_at: new Date().toISOString(),
  })
  if (error) throw error
}

export type ImportMeta = { id: string; source: string; signature: string; mapping: Mapping }

// Saves in batches of 50 through one RPC each; returns how many workouts were new
export async function saveImport(meta: ImportMeta, workouts: ImportedWorkout[], onProgress: (done: number) => void): Promise<number> {
  let added = 0
  const p_import = { id: meta.id, source_label: meta.source.slice(0, 60), header_signature: meta.signature, mapping: meta.mapping }
  for (let i = 0; i < Math.max(1, workouts.length); i += 50) {
    const batch = workouts.slice(i, i + 50).map((w) => ({
      id: w.id,
      name: w.name,
      performed_at: w.performedAt,
      sets: w.sets.map((s) => ({ exercise_key: s.exerciseKey, weight_g: s.weightG, reps: s.reps, kind: s.timed ? 'timed' : 'work' })),
    }))
    const { data, error } = await supabase.rpc('import_workouts', { p_import, p_workouts: batch })
    if (error) throw error
    added += Number(data ?? 0)
    onProgress(Math.min(workouts.length, i + 50))
  }
  return added
}

// The carried-on program: saved, linked to the import, its progress seeded, and made active if none is
export async function saveImportedProgram(
  userId: string, importId: string, program: Program, states: { slotId: string; state: ExerciseState }[], makeActive: boolean,
): Promise<void> {
  await saveProgram(program)
  const { error: linkError } = await supabase.from('imports').update({ program_id: program.id }).eq('id', importId)
  if (linkError) throw linkError
  if (states.length > 0) {
    const { error } = await supabase.from('slot_state').upsert(
      states.map((s) => ({ user_id: userId, slot_id: s.slotId, working_weight_g: s.state.workingWeightG, fail_streak: s.state.failStreak })),
    )
    if (error) throw error
  }
  if (makeActive) {
    const { error } = await supabase.from('user_settings').upsert({ user_id: userId, active_program_id: program.id, next_workout_index: 0 })
    if (error) throw error
  }
}

export type ImportRow = { id: string; source: string; createdAt: string; workoutCount: number }

export async function loadImports(): Promise<ImportRow[]> {
  const { data, error } = await supabase
    .from('imports')
    .select('id, source_label, created_at, workouts(count)')
    .order('created_at', { ascending: false })
  if (error) throw error
  return ((data ?? []) as { id: string; source_label: string; created_at: string; workouts: { count: number }[] }[]).map((r) => ({
    id: r.id, source: r.source_label, createdAt: r.created_at, workoutCount: r.workouts[0]?.count ?? 0,
  }))
}

export async function removeImport(id: string): Promise<void> {
  const { error } = await supabase.rpc('remove_import', { p_import_id: id })
  if (error) throw error
}
