import { useEffect, useState } from 'react'
import { loadMeasurements, loadWeights, saveMeasurement, saveWeight, type Measurement } from '../data/body'
import { addDays, localDate, type WeighIn } from '../domain/trend'
import { formatWeight, gramsFromInput, toGrams, weightNumber } from '../domain/units'
import { DecimalField } from './fields'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const STEP = { kg: 0.1, lb: 0.2 } as const

// Today tab: weigh in with the last value already filled in. Usually two taps: nudge, Log.
export function WeighInCard() {
  const app = useApp()
  const unit = app.weightUnit
  const today = localDate()
  const [entries, setEntries] = useState<WeighIn[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadWeights(addDays(today, -60))
      .then((rows) => {
        if (cancelled) return
        setEntries(rows)
        const last = rows.at(-1)
        setText(last ? weightNumber(last.grams, unit) : '')
      })
      .catch((err: unknown) => { if (!cancelled) setMessage(errorMessage(err)) })
    return () => { cancelled = true }
  }, [today, unit])

  const todays = entries?.find((e) => e.date === today)
  const grams = gramsFromInput(text, unit)
  const valid = grams !== null && grams >= 20_000 && grams <= 400_000

  function nudge(sign: 1 | -1) {
    const base = gramsFromInput(text, unit) ?? 0
    setText(weightNumber(Math.max(0, base + sign * toGrams(STEP[unit], unit)), unit))
  }

  async function log() {
    if (!valid || grams === null) return
    setBusy(true)
    setMessage(null)
    try {
      await saveWeight(app.userId, today, grams)
      setEntries((prev) => [...(prev ?? []).filter((e) => e.date !== today), { date: today, grams }])
      setMessage(todays ? 'Updated today’s weigh-in.' : 'Logged.')
    } catch (err) {
      setMessage(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (!entries) return null
  return (
    <section className="card">
      <div className="card-head">
        <h2>Weigh-in</h2>
        <span className="muted">{todays ? `Today: ${formatWeight(todays.grams, unit)}` : 'Not logged today'}</span>
      </div>
      <div className="weight-row">
        <button className="ghost" aria-label={`Minus ${STEP[unit]} ${unit}`} onClick={() => nudge(-1)}>−</button>
        <label className="weigh-input">
          <input type="text" inputMode="decimal" aria-label={`Body weight in ${unit}`} placeholder={unit === 'kg' ? '72.5' : '160'} value={text} onChange={(e) => setText(e.target.value)} />
          <span className="suffix">{unit}</span>
        </label>
        <button className="ghost" aria-label={`Plus ${STEP[unit]} ${unit}`} onClick={() => nudge(1)}>+</button>
      </div>
      <button className="primary" disabled={!valid || busy} onClick={() => void log()}>{todays ? 'Update' : 'Log weight'}</button>
      {text.trim() !== '' && !valid && <p className="error">Enter your weight, like {unit === 'kg' ? '72.5' : '160'}.</p>}
      {message && <p className="muted" role="status">{message}</p>}
      <p className="muted small-note">Weigh in after waking, before food. The trend matters more than any one day.</p>
    </section>
  )
}

const FIELDS: { key: keyof Omit<Measurement, 'date'>; label: string; min: number; max: number }[] = [
  { key: 'waistMm', label: 'Waist', min: 30, max: 250 },
  { key: 'chestMm', label: 'Chest', min: 30, max: 250 },
  { key: 'hipsMm', label: 'Hips', min: 30, max: 250 },
  { key: 'armMm', label: 'Upper arm', min: 10, max: 100 },
  { key: 'thighMm', label: 'Thigh', min: 20, max: 150 },
]

// Shown when the last tape measurement is a week old or more
export function MeasureCard() {
  const app = useApp()
  const today = localDate()
  const [last, setLast] = useState<Measurement | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Measurement>({ date: today, waistMm: null, chestMm: null, hipsMm: null, armMm: null, thighMm: null })
  const [message, setMessage] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadMeasurements().then((rows) => { if (!cancelled) setLast(rows.at(-1) ?? null) }).catch(() => { if (!cancelled) setLast(null) })
    return () => { cancelled = true }
  }, [])

  if (last === undefined || saved) return saved ? <p className="notice">Measurements saved.</p> : null
  if (last && last.date > addDays(today, -7)) return null

  async function save() {
    if (FIELDS.every((f) => draft[f.key] === null)) return setMessage('Enter at least one measurement.')
    try {
      await saveMeasurement(app.userId, { ...draft, date: today })
      setSaved(true)
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Weekly measurements</h2>
        <span className="muted">{last ? `Last: ${new Date(last.date).toLocaleDateString()}` : 'Not started'}</span>
      </div>
      {!open ? (
        <button className="ghost" onClick={() => setOpen(true)}>Measure now (2 min)</button>
      ) : (
        <>
          <p className="muted small">Use a soft tape, snug but not pressing in, after waking. Waist: at the navel, relaxed, after breathing out. Hips: widest point. Arm and thigh: widest point, relaxed, same side each time.</p>
          <div className="grid2">
            {FIELDS.map((f) => (
              <DecimalField key={f.key} label={f.label} suffix="cm" min={f.min} max={f.max} value={null}
                onChange={(v) => setDraft({ ...draft, [f.key]: v === null ? null : Math.round(v * 10) })} />
            ))}
          </div>
          <button className="primary" onClick={() => void save()}>Save measurements</button>
        </>
      )}
      {message && <p className="error">{message}</p>}
    </section>
  )
}
