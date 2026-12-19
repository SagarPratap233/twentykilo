import { lazy, Suspense, useEffect, useState } from 'react'
import { exerciseName } from '../domain/catalog'
import { formatWeight, gramsFromInput, inUnit, weightNumber, type WeightUnit } from '../domain/units'
import { useApp, useUnit } from './appContext'
import { BodyProgress } from './BodyProgress'
import { TrendsProgress } from './TrendsProgress'
const BodyView = lazy(() => import('./BodyView').then((m) => ({ default: m.BodyView })))
import { seriesByExercise, totalSeries, type Point } from '../domain/stats'
import { loadHistory } from '../data/workouts'
import { Chevron, Icon, Segmented } from './kit'
import { errorMessage } from './errorMessage'

// An estimate shouldn't look more precise than it is: nearest 0.5 kg / 1 lb
const rough = (g: number, unit: WeightUnit) =>
  weightNumber(unit === 'kg' ? Math.round(g / 500) * 500 : gramsFromInput(String(Math.round(inUnit(g, unit))), unit) ?? g, unit)
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export function ProgressScreen() {
  const health = useApp().consents.health
  const [part, setPart] = useState<'strength' | 'body' | 'trends' | 'future'>('strength')
  return (
    <>
      <h1>Progress</h1>
      {health && (
        <Segmented label="Progress" value={part} options={[{ id: 'strength', label: 'Strength' }, { id: 'body', label: 'Body' }, { id: 'trends', label: 'Trends' }, { id: 'future', label: 'Ahead' }]} onChange={setPart} />
      )}
      {part === 'body' && health ? <BodyProgress /> : part === 'trends' && health ? <TrendsProgress /> : part === 'future' && health ? <Suspense fallback={<p className="muted">Loading…</p>}><BodyView onAddReport={() => setPart('body')} /></Suspense> : <StrengthProgress />}
    </>
  )
}

function StrengthProgress() {
  const [series, setSeries] = useState<Map<string, Point[]> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const unit = useUnit()

  useEffect(() => {
    let cancelled = false
    loadHistory(200)
      .then((history) => {
        if (!cancelled) setSeries(seriesByExercise(history))
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) return <p className="error">{error}</p>
  if (!series) return <p className="muted">Loading…</p>
  if (series.size === 0) {
    return (
      <>
        <div className="empty"><p>Log a few workouts and your strength trends will show up here.</p></div>
      </>
    )
  }

  // Most recently trained first
  const entries = [...series.entries()].sort((a, b) => (b[1].at(-1)?.date ?? '').localeCompare(a[1].at(-1)?.date ?? ''))
  const q = query.trim().toLowerCase()
  const visible = entries.filter(([key]) => (exerciseName(key)).toLowerCase().includes(q))
  const total = totalSeries(series)

  return (
    <>
      <label className="search">
        <Icon name="search" className="icon-sm" />
        <input type="search" placeholder="Search exercises" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search exercises" />
      </label>

      {q === '' && total.length > 0 && (
        <>
          <ul className="list card-list">
            <li className="list-row">
              <span className="grow">
                <span className="row-title">Total</span>
                <span className="row-hint">{formatWeight(total.at(-1)?.totalG ?? 0, unit)}</span>
              </span>
              <Sparkline values={total.map((t) => t.totalG)} />
            </li>
          </ul>
          <p className="muted small-note">Total is your latest squat + bench press + deadlift working weight.</p>
        </>
      )}

      {visible.length === 0 && <p className="muted">No exercise matches “{query}”.</p>}
      {visible.length > 0 && (
        <ul className="list card-list">
          {visible.map(([key, points]) => {
            const latest = points.at(-1)
            if (!latest) return null
            const isOpen = open === key
            const bestEver = Math.max(...points.map((p) => p.estMaxG))
            return (
              <li className="list-row stacked" key={key}>
                <button className="row-button" onClick={() => setOpen(isOpen ? null : key)} aria-expanded={isOpen}>
                  <span className="grow">
                    <span className="row-title">{exerciseName(key)}</span>
                    <span className="row-hint">{formatWeight(latest.bestWeightG, unit)} × {latest.bestReps}</span>
                  </span>
                  <Sparkline values={points.map((p) => p.bestWeightG)} />
                  <Chevron open={isOpen} />
                </button>
                {isOpen && (
                  <div className="detail">
                    <div className="stats">
                      <div><span className="stat">{rough(latest.estMaxG, unit)}<small>{unit}</small></span><span className="row-hint">Est. 1-rep max</span></div>
                      <div><span className="stat">{rough(bestEver, unit)}<small>{unit}</small></span><span className="row-hint">Best estimate</span></div>
                      <div><span className="stat">{points.length}</span><span className="row-hint">Sessions</span></div>
                    </div>
                    <ul className="mini-log">
                      {points.slice(-5).reverse().map((p) => (
                        <li key={p.date}>
                          <span className="muted">{shortDate(p.date)}</span>
                          <span>{formatWeight(p.bestWeightG, unit)} × {p.bestReps}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function Sparkline({ values }: { values: number[] }) {
  const recent = values.slice(-20)
  const width = 88
  const height = 32
  if (recent.length < 2) return <span className="spark" style={{ width }} />
  const min = Math.min(...recent)
  const max = Math.max(...recent)
  const span = max - min || 1
  const coords = recent
    .map((v, i) => `${(i / (recent.length - 1)) * width},${height - 3 - ((v - min) / span) * (height - 6)}`)
    .join(' ')
  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <polyline points={coords} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
