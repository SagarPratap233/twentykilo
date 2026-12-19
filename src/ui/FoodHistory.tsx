import { useState } from 'react'
import { makeFoodSheet, resolveDiary, saveDiary, undoDiary } from '../data/foodSheet'
import { readImportFile } from '../data/imports'
import { readSheet, type DiaryEntry, type SheetProblem } from '../domain/foodSheet'
import { localDate } from '../domain/trend'
import { download } from './download'
import { Icon } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

type Stage = { step: 'pick' } | { step: 'review'; entries: DiaryEntry[]; problems: SheetProblem[]; lookedUp: number } | { step: 'done'; added: string[]; total: number }

const date = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const meals = (n: number) => `${n} ${n === 1 ? 'meal' : 'meals'}`

// Past meals through a spreadsheet: download it, fill it in, bring it back
export function FoodHistory({ onClose }: { onClose: () => void }) {
  const { userId } = useApp()
  const [stage, setStage] = useState<Stage>({ step: 'pick' })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const pick = (file: File | undefined) => file && run('Reading…', async () => {
    const read = await readImportFile(file)
    const found = read.kind === 'table' ? readSheet(read.table, localDate()) : null
    if (!found) throw new Error("That doesn't look like a food diary. It needs a Date column and a Food or Calories column. Download the sheet above to start from.")
    if (found.rows.length === 0 && found.problems.length === 0) throw new Error('There are no meals in that file yet. Add a row for each food on the “Food diary” sheet.')
    const built = await resolveDiary(found.rows, userId)
    setStage({ step: 'review', ...built, problems: [...found.problems, ...built.problems].sort((a, b) => a.row - b.row) })
  })

  const days = stage.step === 'review' ? [...new Set(stage.entries.map((e) => e.day))] : []
  return (
    <>
      <header className="page-head">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
        <h1 className="grow">Past meals</h1>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      {stage.step === 'pick' && (
        <>
          <section className="card">
            <h2>1. Get the Excel sheet</h2>
            <p className="muted">It has the right columns, an example, and the meals you've already logged.</p>
            <button className="ghost" disabled={busy !== null} onClick={() => void run('Making the sheet…', async () => download(await makeFoodSheet(), `twentykilo-food-diary-${localDate()}.xlsx`))}>{busy === 'Making the sheet…' ? busy : 'Download the sheet'}</button>
          </section>
          <section className="card">
            <h2>2. Fill it in and upload it</h2>
            <p className="muted">One row for each food. Don't know the calories? Leave them empty and the app looks the food up.</p>
            <label className="primary file-button">
              {busy === 'Reading…' ? busy : 'Choose the file'}
              <input type="file" hidden disabled={busy !== null} accept=".xlsx,.xls,.ods,.csv,.tsv,.txt" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            <p className="muted small-note">Exports from other food apps often work too, if they have a date and calories. The file is read on this phone, not by AI.</p>
          </section>
        </>
      )}

      {stage.step === 'review' && (
        <section className="card">
          <h2>{meals(stage.entries.length)} found</h2>
          {days.length > 0 && <p className="muted">{days.length} {days.length === 1 ? 'day' : 'days'}, {date(days[0]!)} – {date(days.at(-1)!)}. About {Math.round(stage.entries.reduce((s, e) => s + e.items.reduce((a, i) => a + i.nutrients.kcal, 0), 0) / days.length).toLocaleString()} kcal a day.</p>}
          {stage.lookedUp > 0 && <p className="muted">{stage.lookedUp} without calories {stage.lookedUp === 1 ? 'was' : 'were'} worked out from the app's food list.</p>}
          {stage.problems.length > 0 && (
            <div className="error-box">
              <p className="row-title">{stage.problems.length} {stage.problems.length === 1 ? 'row needs' : 'rows need'} a fix and will be left out</p>
              <ul className="mini-log">{stage.problems.slice(0, 8).map((p) => <li key={p.row}><span className="muted">Row {p.row}: {p.reason}</span></li>)}</ul>
              {stage.problems.length > 8 && <p className="muted">and {stage.problems.length - 8} more.</p>}
              <p className="muted">You can fix them in the sheet and upload it again later. Nothing gets added twice.</p>
            </div>
          )}
          <button className="primary" disabled={busy !== null || stage.entries.length === 0} onClick={() => void run('Saving…', async () => {
            const added = await saveDiary(stage.entries, (n) => setBusy(`Saving ${n} of ${stage.entries.length}…`))
            setStage({ step: 'done', added, total: stage.entries.length })
          })}>{busy ?? `Add ${meals(stage.entries.length)}`}</button>
          <button className="link" onClick={() => setStage({ step: 'pick' })}>Choose a different file</button>
        </section>
      )}

      {stage.step === 'done' && (
        <section className="card">
          <h2>{stage.added.length > 0 ? `${meals(stage.added.length)} added` : 'Nothing new'}</h2>
          {stage.total > stage.added.length && <p className="muted">{meals(stage.total - stage.added.length)} were already in your diary and weren't changed.</p>}
          <p className="muted">See how they line up with your body and training in Progress → Trends.</p>
          <button className="primary" onClick={onClose}>Done</button>
          {stage.added.length > 0 && <button className="link danger-text" disabled={busy !== null} onClick={() => {
            if (window.confirm(`Remove the ${meals(stage.added.length)} you just added?`)) void run('Removing…', async () => { await undoDiary(stage.added); setStage({ step: 'pick' }) })
          }}>{busy ?? 'Undo'}</button>}
        </section>
      )}
    </>
  )
}
