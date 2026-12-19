import { useEffect, useMemo, useState } from 'react'
import { deleteMeasurement, deleteWeight, loadMeasurements, loadWeights, saveWeight, type Measurement } from '../data/body'
import { addDays, smoothWeights, weeklyRate, localDate, type TrendPoint } from '../domain/trend'
import { formatWeight, gramsFromInput, weightNumber } from '../domain/units'
import { BodyReports } from './BodyReports'
import { Segmented } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const RANGES = [{ id: '30', label: '30 d' }, { id: '90', label: '90 d' }, { id: 'all', label: 'All' }] as const
type Range = (typeof RANGES)[number]['id']

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export function BodyProgress() {
  const app = useApp()
  const unit = app.weightUnit
  const [points, setPoints] = useState<TrendPoint[] | null>(null)
  const [measures, setMeasures] = useState<Measurement[]>([])
  const [range, setRange] = useState<Range>('90')
  const [selected, setSelected] = useState<string | null>(null) // date being edited
  const [editText, setEditText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [today] = useState(() => localDate())

  useEffect(() => {
    let cancelled = false
    Promise.all([loadWeights(), loadMeasurements()])
      .then(([w, m]) => {
        if (cancelled) return
        setPoints(smoothWeights(w))
        setMeasures(m)
      })
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [version])

  const visible = useMemo(() => {
    if (!points) return []
    if (range === 'all') return points
    const from = addDays(today, -Number(range))
    return points.filter((p) => p.date >= from)
  }, [points, range, today])

  if (error) return <p className="error">{error}</p>
  if (!points) return <p className="muted">Loading…</p>
  if (points.length === 0) {
    return (
      <>
        <div className="card empty"><p>Log your weight on the Today tab. The trend line appears after a few weigh-ins.</p></div>
        <BodyReports onSaved={() => setVersion((v) => v + 1)} />
      </>
    )
  }

  const latest = points.at(-1)!
  const rate = weeklyRate(points, today)
  const sel = points.find((p) => p.date === selected) ?? null

  function pick(date: string) {
    const p = points?.find((x) => x.date === date)
    setSelected(date)
    setEditText(p ? weightNumber(p.grams, unit) : '')
  }

  async function saveEdit() {
    const g = gramsFromInput(editText, unit)
    if (!selected || g === null || g < 20_000 || g > 400_000) return setError(`Enter a weight like ${unit === 'kg' ? '72.5' : '160'}.`)
    try {
      await saveWeight(app.userId, selected, g)
      setSelected(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function remove(kind: 'weight' | 'measure', date: string) {
    if (!window.confirm(`Delete the ${kind === 'weight' ? 'weigh-in' : 'measurements'} from ${shortDate(date)}?`)) return
    try {
      await (kind === 'weight' ? deleteWeight(date) : deleteMeasurement(date))
      setSelected(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const waist = measures.filter((m) => m.waistMm !== null)

  return (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <p className="stat">{weightNumber(latest.trendG, unit)}<small>{unit} trend</small></p>
            <p className="muted">Last weigh-in {formatWeight(latest.grams, unit)} · {shortDate(latest.date)}</p>
          </div>
          {rate !== null && (
            <span className="muted">{rate > 0 ? '+' : ''}{formatWeight(Math.round(latest.trendG * rate), unit)}/week</span>
          )}
        </div>
        <Segmented label="Range" value={range} options={RANGES.map((r) => ({ id: r.id, label: r.label }))} onChange={setRange} />
        <WeightChart points={visible} selected={selected} onPick={pick} />
        <p className="muted small-note">Dots are weigh-ins; the line is the smoothed trend. Tap a dot to change or delete it.</p>
        {sel && (
          <div className="slot-editor">
            <p className="row-title">{shortDate(sel.date)}</p>
            <label className="field">
              Weight ({unit})
              <input type="text" inputMode="decimal" value={editText} onChange={(e) => setEditText(e.target.value)} />
            </label>
            <div className="row">
              <button className="primary small" onClick={() => void saveEdit()}>Save</button>
              <button className="danger small" onClick={() => void remove('weight', sel.date)}>Delete</button>
              <button className="link push-right" onClick={() => setSelected(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      <BodyReports onSaved={() => setVersion((v) => v + 1)} />

      {waist.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Waist</h2>
            <span className="muted">{(waist.at(-1)!.waistMm! / 10).toFixed(1)} cm</span>
          </div>
          <MiniLine values={waist.map((m) => m.waistMm!)} />
          <ul className="list inset">
            {measures.slice(-5).reverse().map((m) => (
              <li className="list-row" key={m.date}>
                <span className="grow">
                  <span className="row-title">{shortDate(m.date)}</span>
                  <span className="row-hint">
                    {[['Waist', m.waistMm], ['Chest', m.chestMm], ['Hips', m.hipsMm], ['Arm', m.armMm], ['Thigh', m.thighMm]]
                      .filter(([, v]) => v !== null)
                      .map(([k, v]) => `${k} ${((v as number) / 10).toFixed(1)}`)
                      .join(' · ')} cm
                  </span>
                </span>
                <button className="link danger-text small-link" onClick={() => void remove('measure', m.date)}>Delete</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

// Raw weigh-ins as tappable dots, the trend as a line
function WeightChart({ points, selected, onPick }: { points: TrendPoint[]; selected: string | null; onPick: (date: string) => void }) {
  const W = 320
  const H = 160
  const pad = 10
  if (points.length === 0) return <p className="muted">No weigh-ins in this range.</p>
  const all = points.flatMap((p) => [p.grams, p.trendG])
  const min = Math.min(...all)
  const max = Math.max(...all)
  const span = max - min || 1000
  const x = (i: number) => pad + (points.length === 1 ? (W - 2 * pad) / 2 : (i / (points.length - 1)) * (W - 2 * pad))
  const y = (g: number) => H - pad - ((g - min) / span) * (H - 2 * pad)
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Body weight chart">
      <polyline points={points.map((p, i) => `${x(i)},${y(p.trendG)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => (
        <circle
          key={p.date}
          cx={x(i)}
          cy={y(p.grams)}
          r={p.date === selected ? 6 : 3.5}
          className={p.date === selected ? 'dot selected' : 'dot'}
          tabIndex={0}
          role="button"
          aria-label={`Weigh-in ${p.date}`}
          onClick={() => onPick(p.date)}
          onKeyDown={(e) => { if (e.key === 'Enter') onPick(p.date) }}
        />
      ))}
    </svg>
  )
}

function MiniLine({ values }: { values: number[] }) {
  const W = 320
  const H = 70
  if (values.length < 2) return null
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 10
  const pts = values.map((v, i) => `${8 + (i / (values.length - 1)) * (W - 16)},${H - 8 - ((v - min) / span) * (H - 16)}`).join(' ')
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  )
}
