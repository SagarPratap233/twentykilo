import { useEffect, useState } from 'react'
import { callAi, PRIVATE_AI } from '../data/ai'
import { deleteReport, loadReports, saveReports } from '../data/bodyReports'
import { readImportFile } from '../data/imports'
import { addMissingWeights } from '../data/body'
import { saveProfile } from '../data/account'
import { completeReport, emptyReport, leanMismatch, reportProblems, reportsFromTable, reportStatus, type BodyReport, type ReportDraft } from '../domain/bca'
import { ageOn, GOAL_LABELS } from '../domain/profile'
import { localDate } from '../domain/trend'
import { formatWeight } from '../domain/units'
import { DecimalField, WeightField } from './fields'
import { fileToBase64 } from './imageTools'
import { PhotoPicker } from './PhotoPicker'
import { ToggleRow } from './kit'
import { useApp } from './appContext'
import { useAiQuota } from './useAiQuota'
import { errorMessage } from './errorMessage'

type Extract = {
  readable: boolean; report_date: string | null; device: string | null; weight_kg: number | null; skeletal_muscle_kg: number | null; fat_mass_kg: number | null
  lean_mass_kg: number | null; body_fat_pct: number | null; visceral_level: number | null; bmr_kcal: number | null; body_water_kg: number | null
  segmental_lean_kg: { left_arm: number | null; right_arm: number | null; left_leg: number | null; right_leg: number | null; trunk: number | null } | null
}

type Mode =
  | { step: 'list' }
  | { step: 'photo' }
  | { step: 'review'; draft: ReportDraft; image: string | null; note: string | null }
  | { step: 'file'; reports: BodyReport[]; skipped: number }

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const g = (kg: number | null) => (kg === null ? null : Math.round(kg * 1000))
const mean = (a: number | null, b: number | null) => (a !== null && b !== null ? (a + b) / 2 : (a ?? b ?? undefined))

function draftFrom(x: Extract, today: string): { draft: ReportDraft; note: string | null } {
  const s = x.segmental_lean_kg
  const draft: ReportDraft = {
    date: x.report_date && /^\d{4}-\d{2}-\d{2}$/.test(x.report_date) ? x.report_date : today,
    device: x.device, weightG: g(x.weight_kg), smmG: g(x.skeletal_muscle_kg), fatMassG: g(x.fat_mass_kg), bodyFatPct: x.body_fat_pct,
    visceralLevel: x.visceral_level, bmrKcal: x.bmr_kcal === null ? null : Math.round(x.bmr_kcal), tbwG: g(x.body_water_kg),
    segments: s ? { armKg: mean(s.left_arm, s.right_arm), legKg: mean(s.left_leg, s.right_leg), trunkKg: s.trunk ?? undefined } : {},
    source: 'ai',
  }
  const note = draft.weightG && draft.fatMassG && x.lean_mass_kg ? leanMismatch(draft.weightG, draft.fatMassG, x.lean_mass_kg * 1000) : null
  return { draft, note }
}

// Progress → Body: reports from a body-composition scale, typed in or read from a file
export function BodyReports({ onSaved }: { onSaved: () => void }) {
  const app = useApp()
  const unit = app.weightUnit
  const quota = useAiQuota()
  const [today] = useState(() => localDate())
  const [reports, setReports] = useState<BodyReport[] | null>(null)
  const [mode, setMode] = useState<Mode>({ step: 'list' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [withWeights, setWithWeights] = useState(true)
  const photoAi = PRIVATE_AI && quota.enabled

  useEffect(() => {
    let cancelled = false
    loadReports().then((r) => { if (!cancelled) setReports(r) }).catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [version])

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const readWithAi = (file: { media_type: string; data: string }, image: string | null) => run(async () => {
    const { data } = await callAi<Extract>('bca_extract', { file })
    quota.refresh()
    if (!data.readable) throw new Error("That doesn't look like a body report. Type the numbers in instead.")
    setMode({ step: 'review', image, ...draftFrom(data, today) })
  })

  const pickFile = (file: File | undefined) => file && run(async () => {
    const read = await readImportFile(file)
    if (read.kind === 'pages') {
      if (!photoAi) throw new Error('Photos and PDFs of reports can’t be read yet. Type the numbers in instead.')
      const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
      if (!pdf) return setMode({ step: 'photo' })
      return readWithAi({ media_type: 'application/pdf', data: await fileToBase64(file) }, null)
    }
    const found = reportsFromTable(read.table)
    if (!found || found.reports.length === 0) throw new Error("Couldn't find dates and body fat in that file. Type the numbers in instead.")
    setMode({ step: 'file', reports: found.reports as BodyReport[], skipped: found.skipped })
  })

  const save = (list: BodyReport[]) => run(async () => {
    await saveReports(app.userId, list)
    if (withWeights) await addMissingWeights(app.userId, list.flatMap((r) => (r.weightG ? [{ date: r.date, grams: r.weightG }] : [])))
    setMode({ step: 'list' })
    setVersion((v) => v + 1)
    onSaved() // the weight chart may have new weigh-ins
  })

  if (!reports) return error ? <p className="error">{error}</p> : null

  if (mode.step === 'photo') {
    return (
      <>
        <PhotoPicker label="Photo of your report" hint="Cover your name and any ID numbers before sending." allowCover busy={busy}
          onSend={(data) => void readWithAi({ media_type: 'image/jpeg', data }, data)} onCancel={() => setMode({ step: 'list' })} />
        {error && <p className="error">{error}</p>}
      </>
    )
  }

  if (mode.step === 'review') {
    const { draft } = mode
    const set = (next: Partial<ReportDraft>) => setMode({ ...mode, draft: { ...draft, ...next } })
    const problems = reportProblems(draft, today)
    return (
      <section className="card">
        <h2>{draft.source === 'ai' ? 'Check every number' : 'Body report'}</h2>
        {mode.image && <a href={`data:image/jpeg;base64,${mode.image}`} target="_blank" rel="noreferrer"><img src={`data:image/jpeg;base64,${mode.image}`} alt="Your report" /></a>}
        {mode.note && <p className="warn">{mode.note}</p>}
        <label className="field">
          Date
          <input type="date" value={draft.date} max={today} onChange={(e) => set({ date: e.target.value })} />
        </label>
        <div className="grid2">
          <DecimalField label="Body fat" suffix="%" value={draft.bodyFatPct} max={75} onChange={(bodyFatPct) => set({ bodyFatPct })} />
          <OptionalWeight label="Weight" grams={draft.weightG} onChange={(weightG) => set({ weightG })} />
          <OptionalWeight label="Fat mass" grams={draft.fatMassG} onChange={(fatMassG) => set({ fatMassG })} />
          <OptionalWeight label="Skeletal muscle" grams={draft.smmG} onChange={(smmG) => set({ smmG })} />
          <DecimalField label="Visceral fat level" value={draft.visceralLevel} max={60} onChange={(visceralLevel) => set({ visceralLevel })} />
          <DecimalField label="BMR" suffix="kcal" value={draft.bmrKcal} max={5000} onChange={(v) => set({ bmrKcal: v === null ? null : Math.round(v) })} />
        </div>
        <p className="muted small-note">Only body fat % is needed. Add the rest if your report has it.</p>
        {problems.map((p) => <p className="error" key={p.message}>{p.message}</p>)}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy || problems.some((p) => p.blocking)} onClick={() => void save([completeReport(draft) as BodyReport])}>{busy ? 'Saving…' : 'Save report'}</button>
        <button className="link" onClick={() => setMode({ step: 'list' })}>Cancel</button>
      </section>
    )
  }

  if (mode.step === 'file') {
    return (
      <section className="card">
        <h2>{mode.reports.length} readings found</h2>
        <p className="muted">{shortDate(mode.reports[0]!.date)} – {shortDate(mode.reports.at(-1)!.date)}, one per day.{mode.skipped > 0 && ` ${mode.skipped} incomplete or impossible rows are left out.`}</p>
        <ul className="mini-log">
          {mode.reports.slice(-5).reverse().map((r) => (
            <li key={r.date}><span className="muted">{shortDate(r.date)}</span><span>{r.bodyFatPct}% fat{r.weightG ? ` · ${formatWeight(r.weightG, unit)}` : ''}</span></li>
          ))}
        </ul>
        <ToggleRow label="Add these weights to my weigh-ins" hint="Days you already weighed in stay as they are" checked={withWeights} onChange={setWithWeights} />
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy} onClick={() => void save(mode.reports)}>{busy ? 'Saving…' : 'Looks right, save them'}</button>
        <button className="link" onClick={() => setMode({ step: 'list' })}>Cancel</button>
      </section>
    )
  }

  const latest = reports.at(-1)
  const age = app.profile.dateOfBirth ? ageOn(app.profile.dateOfBirth, new Date(`${today}T12:00:00`)) : null
  const status = latest && app.profile.sex && age !== null ? reportStatus(latest, app.profile.sex, age) : null
  return (
    <section className="card">
      <div className="card-head">
        <h2>Body reports</h2>
        {latest && <span className="muted">{shortDate(latest.date)}</span>}
      </div>
      {latest ? (
        <>
          <div className="stats">
            <div><span className="stat">{latest.bodyFatPct}<small>%</small></span><span className="row-hint">Body fat</span></div>
            <div><span className="stat">{latest.fatMassG ? formatWeight(latest.fatMassG, unit) : '–'}</span><span className="row-hint">Fat mass</span></div>
            <div><span className="stat">{latest.smmG ? formatWeight(latest.smmG, unit) : '–'}</span><span className="row-hint">Muscle</span></div>
          </div>
          {status ? (
            <>
              <p className="muted">{status.text}</p>
              {status.doctor && <p className="warn">{status.doctor}</p>}
              {status.goal !== app.profile.goal && (
                <div className="error-box">
                  <p className="row-title">Suggested goal: {GOAL_LABELS[status.goal]}</p>
                  <p className="muted">{status.why}</p>
                  <button className="ghost small" disabled={busy} onClick={() => void run(async () => {
                    await saveProfile(app.userId, { goal: status.goal })
                    app.setProfile({ ...app.profile, goal: status.goal })
                    app.open('goal')
                  })}>Use this goal</button>
                </div>
              )}
            </>
          ) : <p className="muted">Add your sex and date of birth in Settings to see what this means.</p>}
        </>
      ) : <p className="muted">Had a body-composition test at a gym or clinic, or own a smart scale? Add the result for better targets.</p>}

      <label className="primary file-button">
        {busy ? 'Reading…' : 'Upload InBody file'}
        <input type="file" hidden accept={photoAi ? '.csv,.tsv,.txt,.xlsx,.xls,.ods,.pdf' : '.csv,.tsv,.txt,.xlsx,.xls,.ods'} onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      <p className="muted small-note">The CSV or Excel export from the InBody app or another smart scale. All your past tests come in at once.</p>
      <button className="ghost" onClick={() => { setError(null); setMode({ step: 'review', draft: emptyReport(today), image: null, note: null }) }}>Type in a report</button>
      {photoAi && <button className="ghost" onClick={() => setMode({ step: 'photo' })}>Photo of a report</button>}
      {error && <p className="error">{error}</p>}

      {reports.length > 0 && (
        <ul className="list inset">
          {reports.slice(-6).reverse().map((r) => (
            <li className="list-row" key={r.date}>
              <button className="row-button" onClick={() => setMode({ step: 'review', draft: r, image: null, note: null })}>
                <span className="grow">
                  <span className="row-title">{shortDate(r.date)}</span>
                  <span className="row-hint">{[`${r.bodyFatPct}% fat`, r.fatMassG && `fat ${formatWeight(r.fatMassG, unit)}`, r.smmG && `muscle ${formatWeight(r.smmG, unit)}`].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
              <button className="link danger-text small-link" onClick={() => {
                if (window.confirm(`Delete the report from ${shortDate(r.date)}?`)) void run(async () => { await deleteReport(r.date); setVersion((v) => v + 1) })
              }}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small-note">General fitness guidance, not medical advice. Scales differ, so compare readings from the same one.</p>
    </section>
  )
}

// Empty (0) means the report doesn't say
function OptionalWeight({ label, grams, onChange }: { label: string; grams: number | null; onChange: (v: number | null) => void }) {
  const unit = useApp().weightUnit
  return <WeightField label={`${label} (${unit})`} grams={grams ?? 0} unit={unit} onChange={(v) => onChange(v === 0 ? null : v)} />
}
