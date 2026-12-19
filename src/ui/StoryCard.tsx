import { useEffect, useState } from 'react'
import { loadStoryData } from '../data/insights'
import type { BodyReport } from '../domain/bca'
import { describe, findings, spacedTests, stretches, toTests, type Stretch, type Test } from '../domain/bodyStory'
import type { DayIntake } from '../domain/energy'
import { addDays } from '../domain/trend'
import type { LoggedWorkout } from '../domain/stats'
import { formatWeight, weightNumber } from '../domain/units'
import { Chevron, Segmented } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

type Range = 'latest' | 'recent' | 'all'
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const percent = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`

// Progress → Trends: body tests, workouts and food on one timeline
export function StoryCard({ reports, today }: { reports: BodyReport[]; today: string }) {
  const unit = useApp().weightUnit
  const [data, setData] = useState<{ intake: DayIntake[]; history: LoggedWorkout[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [range, setRange] = useState<Range>('all')
  const [picked, setPicked] = useState<number | null>(null)
  const [showAll, setShowAll] = useState(false)
  const first = reports[0]?.date

  useEffect(() => {
    if (!first) return
    let cancelled = false
    loadStoryData(first, today).then((d) => { if (!cancelled) setData(d) }).catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [first, today])

  const tests = toTests(reports)
  const spaced = spacedTests(tests)
  if (spaced.length < 2) {
    return (
      <section className="card">
        <h2>Body, training and food together</h2>
        <p className="muted">{tests.length === 0 ? 'Add your body reports (Body tab) to see how your muscle and fat change with your training and food.' : 'Add another body report at least three weeks apart from this one to see what changed.'}</p>
      </section>
    )
  }
  if (error) return <p className="error">{error}</p>
  if (!data) return <section className="card"><h2>Body, training and food together</h2><p className="muted">Loading…</p></section>

  const end = spaced.at(-1)!
  const start = range === 'all' ? spaced[0]! : range === 'latest' ? spaced.at(-2)! : ([...spaced.slice(0, -1)].reverse().find((t) => t.date <= addDays(end.date, -84)) ?? spaced[0]!)
  const list = stretches(tests, data.history, data.intake).filter((s) => s.from >= start.date)
  const total = describe(start, end, data.history, data.intake)
  const shown = tests.filter((t) => t.date >= start.date)
  const signed = (g: number | null) => (g === null ? '–' : `${g > 0 ? '+' : g < 0 ? '−' : ''}${formatWeight(Math.abs(g), unit)}`)
  const at = picked !== null && picked < shown.length ? picked : shown.length - 1

  return (
    <>
      <section className="card">
        <h2>Body, training and food together</h2>
        <Segmented label="Period" value={range} options={[{ id: 'latest', label: 'Latest' }, { id: 'recent', label: '3 months' }, { id: 'all', label: 'All' }]} onChange={(r) => { setRange(r); setPicked(null) }} />
        <p className="muted">{day(start.date)} to {day(end.date)}</p>
        <div className="stats">
          <div><span className="stat small">{signed(total.muscleG)}</span><span className="row-hint">Muscle</span></div>
          <div><span className="stat small">{signed(total.fatG)}</span><span className="row-hint">Fat</span></div>
          <div><span className="stat small">{signed(total.weightG)}</span><span className="row-hint">Weight</span></div>
          <div><span className="stat small">{total.workoutsPerWeek}</span><span className="row-hint">Workouts a week</span></div>
          <div><span className="stat small">{total.strengthPct === null ? '–' : percent(total.strengthPct)}</span><span className="row-hint">Strength</span></div>
          <div><span className="stat small">{total.proteinG === null ? '–' : `${total.proteinG} g`}</span><span className="row-hint">Protein a day</span></div>
        </div>

        <p className="muted" role="status"><strong>{day(shown[at]!.date)}</strong>: muscle {shown[at]!.muscleG === null ? '–' : formatWeight(shown[at]!.muscleG!, unit)}, fat {shown[at]!.fatG === null ? '–' : formatWeight(shown[at]!.fatG!, unit)}</p>
        <TestLine title={`Muscle (${unit})`} tests={shown} value={(t) => t.muscleG} picked={at} onPick={setPicked} />
        <TestLine title={`Fat (${unit})`} tests={shown} value={(t) => t.fatG} picked={at} onPick={setPicked} />
        <StretchBars title="Workouts a week" list={list} value={(s) => s.workoutsPerWeek} />
        {list.some((s) => s.kcal !== null) && <StretchBars title="Calories a day" list={list} value={(s) => s.kcal} />}
        {list.some((s) => s.proteinG !== null) && <StretchBars title="Protein a day (g)" list={list} value={(s) => s.proteinG} />}
        <div className="chart-ends"><span>{day(start.date)}</span><span>{day(end.date)}</span></div>
        <p className="muted small-note">Every row uses the same dates, so you can read straight down. Tap a dot for that test. Each bar covers the time between two tests.</p>
      </section>

      <section className="card">
        <h2>What stands out</h2>
        <ul className="how-list plain">
          {findings(list, (g) => formatWeight(g, unit), day).map((f) => <li key={f.title}><span className="row-title">{f.title}</span><span className="row-hint">{f.text}</span></li>)}
        </ul>
        <button className="row-button" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}><span className="row-title grow">Between each test</span><Chevron open={showAll} /></button>
        {showAll && (
          <div className="table-scroll">
            <table className="story-table">
              <thead><tr><th>Until</th><th>Muscle</th><th>Fat</th><th>Workouts/wk</th><th>Strength</th><th>Kcal</th><th>Protein</th></tr></thead>
              <tbody>{[...list].reverse().map((s) => (
                <tr key={s.to}><td>{day(s.to)}</td><td>{signed(s.muscleG)}</td><td>{signed(s.fatG)}</td><td>{s.workoutsPerWeek}</td><td>{s.strengthPct === null ? '–' : percent(s.strengthPct)}</td><td>{s.kcal?.toLocaleString() ?? '–'}</td><td>{s.proteinG === null ? '–' : `${s.proteinG} g`}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="muted small-note">These are patterns, not proof of cause. One test can be off by about 1 kg from water, food and time of day, so tests under three weeks apart are grouped. Strength is the typical change in estimated max. Food averages need at least 40% of days logged.</p>
      </section>
    </>
  )
}

const [W, L] = [320, 34]
const num = (d: string) => Date.parse(d) / 86_400_000
const scaleX = (from: string, to: string) => (d: string) => L + ((num(d) - num(from)) / Math.max(1, num(to) - num(from))) * (W - L - 8)

function TestLine({ title, tests, value, picked, onPick }: { title: string; tests: Test[]; value: (t: Test) => number | null; picked: number; onPick: (i: number) => void }) {
  const unit = useApp().weightUnit
  const known = tests.map((t, i) => ({ t, i, v: value(t) })).filter((k): k is { t: Test; i: number; v: number } => k.v !== null)
  if (known.length < 2) return null
  const H = 74
  const x = scaleX(tests[0]!.date, tests.at(-1)!.date)
  const [lo, hi] = [Math.min(...known.map((k) => k.v)), Math.max(...known.map((k) => k.v))]
  const pad = Math.max(0, 2000 - (hi - lo)) / 2 // at least 2 kg tall, so small wobbles look small
  const y = (v: number) => 8 + ((hi + pad - v) / (hi - lo + 2 * pad)) * (H - 16)
  return (
    <>
      <p className="chart-title">{title}</p>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={title}>
        {[hi, lo].map((g) => <g key={g}><line x1={L} x2={W} y1={y(g)} y2={y(g)} className="grid-line" /><text x={L - 6} y={y(g) + 3} textAnchor="end" className="axis-text">{weightNumber(g, unit)}</text></g>)}
        <polyline points={known.map((k) => `${x(k.t.date)},${y(k.v)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {known.map((k) => (
          <g key={k.t.date} role="button" tabIndex={0} aria-label={`${day(k.t.date)}: ${formatWeight(k.v, unit)}`} onClick={() => onPick(k.i)} onPointerEnter={() => onPick(k.i)} onKeyDown={(e) => { if (e.key === 'Enter') onPick(k.i) }}>
            <circle cx={x(k.t.date)} cy={y(k.v)} r={12} fill="transparent" />
            <circle cx={x(k.t.date)} cy={y(k.v)} r={4} className={k.i === picked ? 'dot selected' : 'dot'} />
          </g>
        ))}
      </svg>
    </>
  )
}

function StretchBars({ title, list, value }: { title: string; list: Stretch[]; value: (s: Stretch) => number | null }) {
  const H = 62
  const x = scaleX(list[0]!.from, list.at(-1)!.to)
  const max = Math.max(1, ...list.map((s) => value(s) ?? 0))
  const y = (v: number) => 16 + (1 - v / max) * (H - 18)
  return (
    <>
      <p className="chart-title">{title}</p>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${list.map((s) => `${day(s.from)} to ${day(s.to)} ${value(s) ?? 'not logged'}`).join('; ')}`}>
        <line x1={L} x2={W} y1={y(0)} y2={y(0)} className="grid-line" />
        {list.map((s) => {
          const v = value(s)
          const [left, w] = [x(s.from) + 1, Math.max(2, x(s.to) - x(s.from) - 2)]
          return v === null ? null : <g key={s.to}><rect x={left} y={y(v)} width={w} height={y(0) - y(v)} rx={Math.min(3, (y(0) - y(v)) / 2)} className="bar" /><text x={left + w / 2} y={y(v) - 4} textAnchor="middle" className="axis-text">{v.toLocaleString()}</text></g>
        })}
      </svg>
    </>
  )
}
