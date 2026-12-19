import { useEffect, useMemo, useState } from 'react'
import { CATALOG, findExercise } from '../domain/catalog'
import {
  applyMapping, customExerciseKey, detectKnownMapping, exerciseNames, headerSignature, mappingProblems, matchExercise,
  programFromImport, summarize, type DateFormat, type ExerciseChoices, type Layout, type Mapping, type SetCell, type Table,
} from '../domain/importMapping'
import { formatWeight } from '../domain/units'
import { callAi, AiError } from '../data/ai'
import { fileToBase64, loadBitmap, toJpegBase64 } from './imageTools'
import { loadImports, loadSavedMapping, readImportFile, removeImport, saveImport, saveImportedProgram, saveMapping, type ImportRow } from '../data/imports'
import { loadSettings } from '../data/programs'
import { Chevron, Icon } from './kit'
import { useApp } from './appContext'
import { useAiQuota } from './useAiQuota'
import { errorMessage } from './errorMessage'

type Stage =
  | { step: 'pick' }
  | { step: 'reading'; note: string }
  | { step: 'review'; table: Table; source: string; signature: string; mapping: Mapping; choices: ExerciseChoices; usedAi: boolean }
  | { step: 'saving'; done: number; total: number }
  | { step: 'finished'; added: number; programName: string | null }

const EXTRACT_HEADERS = ['date', 'workout_name', 'exercise', 'weight', 'sets', 'reps', 'confidence']
const EXTRACT_MAPPING: Mapping = {
  layout: 'sets_in_one_row',
  columns: { date: 'date', workout_name: 'workout_name', exercise: 'exercise', weight: 'weight', reps: 'reps', sets: 'sets', set_columns: [] },
  set_cell: 'reps',
  date_format: 'YYYY-MM-DD',
  unit: 'kg',
}

type AiMapping = Mapping & { exercise_matches: { name: string; exercise_id: string | null; confidence: number }[] }
type AiExtract = { rows: { date: string; workout_name: string | null; exercise: string; weight: number | null; unit: 'kg' | 'lb'; sets: number; reps: number; confidence: number }[] }

export function ImportScreen({ onDone }: { onDone: () => void }) {
  const app = useApp()
  const quota = useAiQuota()
  const [stage, setStage] = useState<Stage>({ step: 'pick' })
  const [error, setError] = useState<string | null>(null)
  const [past, setPast] = useState<ImportRow[] | null>(null)
  const [pastVersion, setPastVersion] = useState(0)
  const [showColumns, setShowColumns] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadImports().then((rows) => { if (!cancelled) setPast(rows) }).catch(() => { if (!cancelled) setPast([]) })
    return () => { cancelled = true }
  }, [pastVersion])

  // Exercise names → keys: our own matching first, then the AI's suggestion, else keep it as a custom exercise
  function initialChoices(table: Table, mapping: Mapping, aiMatches: AiMapping['exercise_matches'] = []): ExerciseChoices {
    return Object.fromEntries(
      exerciseNames(table, mapping).map((name) => {
        const ai = aiMatches.find((m) => m.name === name && m.exercise_id && findExercise(m.exercise_id) && m.confidence >= 0.6)
        return [name, matchExercise(name) ?? ai?.exercise_id ?? customExerciseKey(name)]
      }),
    )
  }

  async function pickFile(file: File | undefined) {
    if (!file) return
    setError(null)
    setStage({ step: 'reading', note: 'Reading the file…' })
    try {
      const read = await readImportFile(file)
      if (read.kind === 'pages') return await extractPages(read.files)
      const { table } = read
      if (table.rows.length === 0) throw new Error('That file has no rows to import.')
      const signature = headerSignature(table.headers)
      // Cheapest first: a mapping you confirmed before (if it still finds workouts), then a known app, then AI
      const saved = await loadSavedMapping(signature).catch(() => null)
      const savedWorks = saved !== null && mappingProblems(saved.mapping, table.headers).length === 0
        && applyMapping(table, saved.mapping, initialChoices(table, saved.mapping)).workouts.length > 0
      const known = savedWorks ? saved : detectKnownMapping(table.headers)
      if (known) {
        setStage({ step: 'review', table, signature, source: known.source, mapping: known.mapping, choices: initialChoices(table, known.mapping), usedAi: false })
        return
      }
      if (!quota.enabled) {
        // No AI: start from a best guess and let the user pick the columns
        const guess = guessMapping(table)
        setShowColumns(true)
        setStage({ step: 'review', table, signature, source: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Spreadsheet', mapping: guess, choices: initialChoices(table, guess), usedAi: false })
        return
      }
      setStage({ step: 'reading', note: 'Working out the columns with AI…' })
      const exerciseCol = guessExerciseColumn(table)
      const label = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Spreadsheet'
      try {
        const { data } = await callAi<AiMapping>('import_mapping', {
          headers: table.headers,
          rows: table.rows.slice(0, 20),
          exercise_names: exerciseCol < 0 ? [] : [...new Set(table.rows.map((r) => r[exerciseCol] ?? '').filter(Boolean))].slice(0, 300),
          catalog: CATALOG.map((e) => ({ id: e.id, name: e.name })),
        })
        quota.refresh()
        const { exercise_matches: matches, ...mapping } = data
        setStage({ step: 'review', table, signature, source: label, mapping, choices: initialChoices(table, mapping, matches), usedAi: true })
      } catch (err) {
        // AI didn't work: carry on with a best guess and let the user check the columns
        const guess = guessMapping(table)
        setError(`${err instanceof AiError ? err.message : errorMessage(err)} Check the columns below instead.`)
        setShowColumns(true)
        setStage({ step: 'review', table, signature, source: label, mapping: guess, choices: initialChoices(table, guess), usedAi: false })
      }
    } catch (err) {
      setError(err instanceof AiError ? `${err.message} You can still pick the columns yourself.` : errorMessage(err))
      setStage({ step: 'pick' })
    }
  }

  async function extractPages(files: File[]) {
    if (!quota.enabled) throw new Error('Reading photos and PDFs needs AI reading, which is off. Turn it on in Settings → Privacy, or export a CSV instead.')
    setStage({ step: 'reading', note: 'Reading the pages with AI. This can take up to 30 seconds…' })
    const payloadFiles = await Promise.all(
      files.map(async (f) =>
        f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
          ? { media_type: 'application/pdf' as const, data: await fileToBase64(f) }
          : { media_type: 'image/jpeg' as const, data: toJpegBase64(await loadBitmap(f)) },
      ),
    )
    const { data } = await callAi<AiExtract>('import_extract', { files: payloadFiles })
    quota.refresh()
    if (data.rows.length === 0) throw new Error("AI couldn't find any logged sets in that file.")
    const table: Table = {
      headers: EXTRACT_HEADERS,
      rows: data.rows.map((r) => [r.date, r.workout_name ?? 'Workout', r.exercise, r.weight === null ? '' : `${r.weight} ${r.unit}`, String(r.sets), String(r.reps), String(r.confidence)]),
    }
    setStage({ step: 'review', table, signature: headerSignature(EXTRACT_HEADERS), source: files[0]?.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Photo', mapping: EXTRACT_MAPPING, choices: initialChoices(table, EXTRACT_MAPPING), usedAi: true })
  }

  const review = stage.step === 'review' ? stage : null
  const problems = review ? mappingProblems(review.mapping, review.table.headers) : []
  const result = useMemo(
    () => (review && problems.length === 0 ? applyMapping(review.table, review.mapping, review.choices) : null),
    [review, problems.length],
  )
  const summary = result ? summarize(result.workouts) : null

  function update(next: Partial<Extract<Stage, { step: 'review' }>>) {
    if (!review) return
    const merged = { ...review, ...next }
    // New columns can mean new exercise names: keep choices already made, add the rest
    if (next.mapping) merged.choices = { ...initialChoices(merged.table, merged.mapping), ...review.choices }
    setStage(merged)
  }

  async function save() {
    if (!review || !result || result.workouts.length === 0) return
    setError(null)
    const importId = crypto.randomUUID()
    setStage({ step: 'saving', done: 0, total: result.workouts.length })
    try {
      const meta = { id: importId, source: review.source, signature: review.signature, mapping: review.mapping }
      const added = await saveImport(meta, result.workouts, (done) => setStage({ step: 'saving', done, total: result.workouts.length }))
      await saveMapping(app.userId, review.signature, review.source, review.mapping).catch(() => undefined)
      if (added === 0) {
        await removeImport(importId) // nothing new: don't leave an empty import behind
        setStage({ step: 'finished', added: 0, programName: null })
        return
      }
      let programName: string | null = null
      const made = programFromImport(result.workouts, review.source, () => crypto.randomUUID(), app.weightUnit)
      if (made) {
        const settings = await loadSettings()
        await saveImportedProgram(app.userId, importId, made.program, made.states, settings.activeProgramId === null)
        programName = made.program.name
      }
      setStage({ step: 'finished', added, programName })
      setPastVersion((v) => v + 1)
    } catch (err) {
      setError(`Couldn't finish the import: ${errorMessage(err)} Workouts already saved stay; importing the file again adds only the rest.`)
      setStage(review)
    }
  }

  async function remove(row: ImportRow) {
    if (!window.confirm(`Remove the ${row.source} import? Its ${row.workoutCount} workouts and the program it created are deleted. Everything else stays.`)) return
    try {
      await removeImport(row.id)
      setPastVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <>
      <header className="page-head">
        <button className="icon-btn" onClick={onDone} aria-label="Back"><Icon name="back" /></button>
        <h1 className="title-lg grow">Import history</h1>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {stage.step === 'pick' && (
        <>
          <section className="card">
            <p className="muted">Export your history from StrongLifts, Strong, Hevy or a spreadsheet and pick the file here. CSV, Excel, JSON and text files are read on your phone.</p>
            <label className="primary file-button">
              Choose a file
              <input type="file" hidden accept=".csv,.tsv,.txt,.json,.xlsx,.xls,.ods,.pdf,image/*,text/csv,application/json" onChange={(e) => void pickFile(e.target.files?.[0])} />
            </label>
            {quota.enabled
              ? <p className="muted small-note">Photos and PDFs of a log are read by AI. {quota.label('import') ?? ''}</p>
              : <p className="muted small-note">AI reading is off, so photos and PDFs can't be imported and you pick spreadsheet columns yourself.</p>}
          </section>
          <button className="link center-self" onClick={onDone}>Skip for now</button>
          {past && past.length > 0 && (
            <>
              <h2 className="section-title">Earlier imports</h2>
              <ul className="list card-list">
                {past.map((p) => (
                  <li className="list-row" key={p.id}>
                    <span className="grow">
                      <span className="row-title">{p.source}</span>
                      <span className="row-hint">{new Date(p.createdAt).toLocaleDateString()} · {p.workoutCount} workouts</span>
                    </span>
                    <button className="danger small" onClick={() => void remove(p)}>Remove</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {stage.step === 'reading' && <section className="card"><p className="muted">{stage.note}</p></section>}

      {review && (
        <>
          <section className="card">
            <div className="card-head">
              <h2>{review.source}</h2>
              <span className="muted">{review.usedAi ? 'Columns found by AI' : 'Columns recognised'}</span>
            </div>
            {summary ? (
              <>
                <p className="stat">{summary.workoutCount}<small>workouts</small></p>
                {summary.firstDate && summary.lastDate && (
                  <p className="muted">{new Date(summary.firstDate).toLocaleDateString()} – {new Date(summary.lastDate).toLocaleDateString()} · weights in {review.mapping.unit}</p>
                )}
              </>
            ) : (
              <p className="error">{problems.join(' ')}</p>
            )}
          </section>

          <section className="card">
            <button className="row-button" onClick={() => setShowColumns(!showColumns)} aria-expanded={showColumns}>
              <span className="row-title grow">Columns</span>
              <Chevron open={showColumns} />
            </button>
            {showColumns && <MappingEditor table={review.table} mapping={review.mapping} onChange={(mapping) => update({ mapping })} />}
          </section>

          {summary && summary.exercises.length > 0 && (
            <>
              <h2 className="section-title">Exercises</h2>
              <ul className="list card-list">
                {exerciseNames(review.table, review.mapping).map((name) => {
                  const key = review.choices[name] ?? null
                  const s = key ? summary.exercises.find((e) => e.key === key) : undefined
                  return (
                    <li className="list-row stacked" key={name}>
                      <span className="row-title">{name}</span>
                      <select
                        aria-label={`Exercise for ${name}`}
                        value={key ?? '__skip'}
                        onChange={(e) => update({ choices: { ...review.choices, [name]: e.target.value === '__skip' ? null : e.target.value } })}
                      >
                        <option value={customExerciseKey(name)}>Keep as its own exercise</option>
                        {CATALOG.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                        <option value="__skip">Don't import</option>
                      </select>
                      {s && (
                        <span className="row-hint">
                          {s.sessions} sessions · {s.timed
                            ? `best ${s.bestSet.reps} seconds`
                            : s.bestSet.weightG === 0
                              ? `bodyweight · best ${s.bestSet.reps} reps`
                              : `last ${formatWeight(s.lastWorkingG, app.weightUnit)} · best ${formatWeight(s.bestSet.weightG, app.weightUnit)} × ${s.bestSet.reps}`}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          {result && result.skippedRows > 0 && (
            <p className="muted small-note">{result.skippedRows} exercises you skipped (no reps logged) are left out.</p>
          )}
          {result && result.assistedSets > 0 && (
            <p className="muted small-note">{result.assistedSets} assisted sets are kept as separate “Assisted …” exercises, without the help weight, so they don't count as full bodyweight sets.</p>
          )}

          {result && result.problems.length > 0 && (
            <>
              <h2 className="section-title">Rows that won't import ({result.problems.length})</h2>
              <ul className="list card-list">
                {result.problems.slice(0, 20).map((p) => (
                  <li className="list-row" key={`${p.row}-${p.reason}`}>
                    <span className="row-title grow">Row {p.row}</span>
                    <span className="row-value">{p.reason}</span>
                  </li>
                ))}
              </ul>
              {result.problems.length > 20 && <p className="muted small-note">…and {result.problems.length - 20} more.</p>}
            </>
          )}

          <button className="primary" disabled={!result || result.workouts.length === 0} onClick={() => void save()}>
            Import {result?.workouts.length ?? 0} workouts
          </button>
          <button className="link" onClick={() => setStage({ step: 'pick' })}>Choose a different file</button>
        </>
      )}

      {stage.step === 'saving' && (
        <section className="card">
          <p className="muted">Saving {stage.done} of {stage.total} workouts…</p>
          <progress value={stage.done} max={stage.total} />
        </section>
      )}

      {stage.step === 'finished' && (
        <section className="card">
          <h2>{stage.added === 0 ? 'Nothing new' : `${stage.added} workouts imported`}</h2>
          <p className="muted">
            {stage.added === 0
              ? 'Every workout in that file is already in your history.'
              : stage.programName
                ? `Your history is in, and “${stage.programName}” carries on from your last weights. Change it any time in Programs.`
                : 'Your history is in. Pick a program to continue.'}
          </p>
          <button className="primary" onClick={onDone}>Done</button>
          <button className="link" onClick={() => setStage({ step: 'pick' })}>Import another file</button>
        </section>
      )}
    </>
  )
}

const LAYOUTS: { id: Layout; label: string }[] = [
  { id: 'one_set_per_row', label: 'One row per set' },
  { id: 'sets_in_one_row', label: 'One row per exercise (sets × reps)' },
  { id: 'set_per_column', label: 'One column per set' },
]
const DATE_FORMATS: DateFormat[] = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD-MM-YYYY', 'DD.MM.YYYY']

// Edit which column is which; the preview re-runs on the phone, with no new AI call
function MappingEditor({ table, mapping, onChange }: { table: Table; mapping: Mapping; onChange: (m: Mapping) => void }) {
  const col = (label: string, value: string | null, set: (v: string | null) => void, optional = true) => (
    <label className="field">
      {label}
      <select value={value ?? ''} onChange={(e) => set(e.target.value || null)}>
        {optional && <option value="">None</option>}
        {table.headers.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </label>
  )
  const cols = mapping.columns
  const paired = mapping.layout === 'set_per_column' && (cols.set_weight_columns?.length ?? 0) > 0
  const setCols = (c: Partial<Mapping['columns']>) => onChange({ ...mapping, columns: { ...cols, ...c } })
  return (
    <div className="slot-editor">
      <label className="field">
        Layout
        <select value={mapping.layout} onChange={(e) => onChange({ ...mapping, layout: e.target.value as Layout })}>
          {LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </label>
      {col('Date', cols.date, (v) => setCols({ date: v ?? '' }), false)}
      {col('Workout name', cols.workout_name, (v) => setCols({ workout_name: v }))}
      {col('Exercise', cols.exercise, (v) => setCols({ exercise: v ?? '' }), false)}
      {!paired && col('Weight', cols.weight, (v) => setCols({ weight: v }))}
      {mapping.layout !== 'set_per_column' && col('Reps', cols.reps, (v) => setCols({ reps: v }))}
      {mapping.layout === 'sets_in_one_row' && col('Sets', cols.sets, (v) => setCols({ sets: v }))}
      {paired && <p className="muted small-note">Reps and weight are read from each set's own columns.</p>}
      {mapping.layout === 'set_per_column' && !paired && (
        <>
          <fieldset className="field">
            <legend>Set columns</legend>
            {table.headers.map((h) => (
              <label className="check" key={h}>
                <input
                  type="checkbox"
                  checked={cols.set_columns.includes(h)}
                  onChange={(e) => setCols({ set_columns: e.target.checked ? table.headers.filter((x) => x === h || cols.set_columns.includes(x)) : cols.set_columns.filter((x) => x !== h) })}
                />
                {h}
              </label>
            ))}
          </fieldset>
          <label className="field">
            Each set cell holds
            <select value={mapping.set_cell} onChange={(e) => onChange({ ...mapping, set_cell: e.target.value as SetCell })}>
              <option value="reps">Reps (weight in its own column)</option>
              <option value="weight_x_reps">Weight × reps, e.g. 60x5</option>
              <option value="reps_x_weight">Reps × weight, e.g. 5x60</option>
            </select>
          </label>
        </>
      )}
      <div className="grid2">
        <label className="field">
          Date format
          <select value={mapping.date_format} onChange={(e) => onChange({ ...mapping, date_format: e.target.value as DateFormat })}>
            {DATE_FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <label className="field">
          Weights in
          <select value={mapping.unit} onChange={(e) => onChange({ ...mapping, unit: e.target.value as Mapping['unit'] })}>
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </select>
        </label>
      </div>
      <p className="muted small">Example row: {table.rows[0]?.join(' · ')}</p>
    </div>
  )
}

function guessExerciseColumn(table: Table): number {
  return table.headers.findIndex((h) => /exercise|lift|movement/i.test(h))
}

// Without AI: pick columns by their names, so most spreadsheets need only a check
function guessMapping(table: Table): Mapping {
  const find = (re: RegExp) => table.headers.find((h) => re.test(h)) ?? null
  const setColumns = table.headers.filter((h) => /^set ?\d+$/i.test(h.trim()))
  const sets = find(/^sets?$/i)
  return {
    layout: setColumns.length > 0 ? 'set_per_column' : sets ? 'sets_in_one_row' : 'one_set_per_row',
    columns: {
      date: find(/date|day|time/i) ?? table.headers[0] ?? '',
      workout_name: find(/workout|session|title|routine/i),
      exercise: find(/exercise|lift|movement/i) ?? table.headers[1] ?? '',
      weight: find(/weight|kg|lb|load/i),
      reps: find(/^reps?$|repetitions/i),
      sets,
      set_columns: setColumns,
    },
    set_cell: 'reps',
    date_format: 'YYYY-MM-DD',
    unit: table.headers.some((h) => /lb/i.test(h)) ? 'lb' : 'kg',
  }
}
