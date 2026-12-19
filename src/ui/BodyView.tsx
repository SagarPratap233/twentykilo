import { useEffect, useMemo, useRef, useState } from 'react'
import { loadInsights, type Insights } from '../data/insights'
import { loadMeasurements, type Measurement } from '../data/body'
import { currentReport, leanMassG } from '../domain/bca'
import { bodyShape, type ShapeInput } from '../domain/bodyShape'
import { FULL_SESSIONS, nextTarget, projectBody, projectionAt, projectLift, PROJECTION_WEEKS, SCENARIO_LABELS, type LiftPoint, type ProjectionInput, type Scenario } from '../domain/bodyProjection'
import { estimateMaintenance, MIN_DAYS } from '../domain/energy'
import { exerciseName, findExercise } from '../domain/catalog'
import { EXPERIENCE_LABELS } from '../domain/profile'
import { targetOn } from '../domain/targets'
import { addDays, smoothWeights } from '../domain/trend'
import { formatWeight, toGrams } from '../domain/units'
import { BodyFigure } from './BodyFigure'
import { ProgressPhotos } from './ProgressPhotos'
import { targetInputs } from './targetInputs'
import { Chevron } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const round1 = (n: number) => Math.round(n * 10) / 10

export function BodyView({ onAddReport }: { onAddReport: () => void }) {
  const app = useApp()
  const [data, setData] = useState<Insights | null>(null)
  const [tape, setTape] = useState<Measurement | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadInsights(), loadMeasurements()])
      .then(([d, m]) => { if (!cancelled) { setTape(m.at(-1) ?? null); setData(d) } })
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [])

  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>
  const inputs = targetInputs(app.profile, data)
  const report = currentReport(data.reports, data.today)
  const trendG = smoothWeights(data.weights).at(-1)?.trendG ?? null
  const missing = !app.profile.sex || !app.profile.heightMm || !app.profile.dateOfBirth ? 'profile' : !report ? 'report' : 'weight'
  const leanG = report && trendG !== null ? leanMassG(report, trendG) : null

  return (
    <>
      {inputs && report && leanG !== null && trendG !== null ? (
        <Figure data={data} tape={tape} shape={{
          sex: inputs.sex, heightCm: inputs.heightCm, segments: report.segments,
          // Lean mass from the report; today's scale trend decides the rest
          leanKg: Math.min(leanG / 1000, (trendG / 1000) * 0.97), fatKg: Math.max(trendG - leanG, trendG * 0.03) / 1000,
          tape: tapeOf(tape, data.today),
        }} age={inputs.ageYears} />
      ) : (
        <section className="card empty">
          <h2>Your body view</h2>
          {missing === 'profile' ? (
            <><p>This draws your body today and in 12 weeks. First add your sex and height in Settings.</p><button className="primary" onClick={() => app.open('settings')}>Open Settings</button></>
          ) : missing === 'report' ? (
            <><p>This draws your body today and in 12 weeks. It needs one body report, like InBody, from the last 6 months.</p><button className="primary" onClick={onAddReport}>Add a body report</button></>
          ) : (
            <><p>This draws your body today and in 12 weeks. Log one weigh-in to see it.</p><button className="primary" onClick={() => app.open('workout')}>Log my weight</button></>
          )}
        </section>
      )}
      <Lifts data={data} />
      <ProgressPhotos />
    </>
  )
}

// Tape older than two months no longer describes today
function tapeOf(m: Measurement | null, today: string): ShapeInput['tape'] {
  if (!m || m.date < addDays(today, -60)) return undefined
  const cm = (mm: number | null) => (mm === null ? undefined : mm / 10)
  return { waist: cm(m.waistMm), chest: cm(m.chestMm), hips: cm(m.hipsMm), upperArm: cm(m.armMm), thigh: cm(m.thighMm) }
}

function Figure({ data, shape, age, tape }: { data: Insights; shape: ShapeInput; age: number; tape: Measurement | null }) {
  const app = useApp()
  const unit = app.weightUnit
  const { today } = data
  const [week, setWeek] = useState(0)
  const [view, setView] = useState<'front' | 'side'>('front')
  const [scenario, setScenario] = useState<Scenario>('as_is')
  const [showHow, setShowHow] = useState(false)
  const [playing, setPlaying] = useState(false)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const estimate = estimateMaintenance(data.weights, data.intake, today)
  const input: ProjectionInput | null = useMemo(() => {
    if (!estimate.ok || !app.profile.experience) return null
    const since = addDays(today, -28)
    const food = data.intake.filter((d) => d.day >= since && d.day < today)
    const hits = food.filter((d) => { const t = targetOn(data.targets, d.day); return d.proteinG >= (t ? t.proteinG * 0.95 : shape.leanKg * 2) }).length
    return {
      sex: shape.sex, ageYears: age, experience: app.profile.experience, leanKg: shape.leanKg, fatKg: shape.fatKg,
      weeklyChangeKg: estimate.ratePerWeekG / 1000,
      sessionsPerWeek: data.history.filter((w) => w.performedAt.slice(0, 10) >= since).length / 4,
      proteinShare: food.length > 0 ? hits / food.length : 0,
    }
  }, [estimate, app.profile.experience, data, shape, age, today])
  const projection = useMemo(() => (input ? projectBody(input, scenario) : null), [input, scenario])

  const now = useMemo(() => bodyShape(shape), [shape])
  const point = projection ? projectionAt(projection, week) : null
  const later = point && week > 0 ? bodyShape(shape, { leanKg: point.leanKg.likely, fatKg: point.fatKg.likely }) : null

  function play() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setWeek(PROJECTION_WEEKS)
    cancelAnimationFrame(frame.current)
    setPlaying(true)
    const start = performance.now()
    const tick = (t: number) => {
      const f = Math.min(1, Math.max(0, (t - start) / 4000))
      setWeek(f * PROJECTION_WEEKS)
      if (f < 1) frame.current = requestAnimationFrame(tick)
      else setPlaying(false)
    }
    frame.current = requestAnimationFrame(tick)
  }
  function slide(v: number) {
    cancelAnimationFrame(frame.current)
    setPlaying(false)
    setWeek(v)
  }

  const kg = (n: number) => formatWeight(Math.round(n * 10) * 100, unit)
  const fatPct = point ? round1((point.fatKg.likely / (point.fatKg.likely + point.leanKg.likely)) * 100) : round1((shape.fatKg / (shape.fatKg + shape.leanKg)) * 100)
  return (
    <section className="card">
      <div className="card-head">
        <h2>{week === 0 ? 'Today' : `In ${Math.round(week)} ${Math.round(week) === 1 ? 'week' : 'weeks'}`}</h2>
        <button className="link small-link" onClick={() => setView(view === 'front' ? 'side' : 'front')}>{view === 'front' ? 'Side view' : 'Front view'}</button>
      </div>
      <BodyFigure today={now} later={later} view={view} />
      <div className="stats">
        <div><span className="stat small">{kg(point ? point.leanKg.likely + point.fatKg.likely : shape.leanKg + shape.fatKg)}</span><span className="row-hint">Weight</span></div>
        <div><span className="stat small">{kg(point?.fatKg.likely ?? shape.fatKg)}</span><span className="row-hint">{week > 0 && point ? `Fat: ${kg(point.fatKg.low)}–${kg(point.fatKg.high)}` : `Fat (${fatPct}%)`}</span></div>
        <div><span className="stat small">{kg(point?.leanKg.likely ?? shape.leanKg)}</span><span className="row-hint">{week > 0 && point ? `Lean: ${kg(point.leanKg.low)}–${kg(point.leanKg.high)}` : 'Lean mass'}</span></div>
      </div>
      {projection && input ? (
        <>
          <label className="field">
            Today → +{PROJECTION_WEEKS} weeks
            <input type="range" min={0} max={PROJECTION_WEEKS} step={0.1} value={week} aria-valuetext={`Week ${Math.round(week)}`} onChange={(e) => slide(Number(e.target.value))} />
          </label>
          <div className="chips" role="group" aria-label="Scenario">
            {(Object.keys(SCENARIO_LABELS) as Scenario[]).map((s) => <button key={s} className={s === scenario ? 'chip active' : 'chip'} aria-pressed={s === scenario} onClick={() => setScenario(s)}>{SCENARIO_LABELS[s]}</button>)}
          </div>
          <button className="ghost" disabled={playing} onClick={play}>Play journey</button>
          {projection.atFloor && <p className="warn">This stops at {projection.fatFloorPct}% body fat, the bottom of the healthy range. Going lower isn't a good idea.</p>}
          <button className="row-button" onClick={() => setShowHow(!showHow)} aria-expanded={showHow}><span className="row-title grow">How this is calculated</span><Chevron open={showHow} /></button>
          {showHow && (
            <ol className="how-list">
              <li><span className="row-title">Starting point</span><span className="row-hint">Lean {round1(shape.leanKg)} kg from your latest body report, the rest of your {round1(shape.leanKg + shape.fatKg)} kg trend weight is fat.{shape.tape && tape ? ' Tape measurements set the outline where you have them.' : ''}</span></li>
              <li><span className="row-title">Scale change: {input.weeklyChangeKg.toFixed(2)} kg a week</span><span className="row-hint">From your food and weight logs. See Trends for the sums.</span></li>
              <li><span className="row-title">Effort: {Math.round(projection.effort * 100)}%</span><span className="row-hint">You trained {round1(input.sessionsPerWeek)}× a week ({FULL_SESSIONS}× counts as full) and hit protein on {Math.round(input.proteinShare * 100)}% of logged days. Training × (half + half × protein).</span></li>
              <li><span className="row-title">Lean: {projection.leanPerWeek.low.toFixed(2)} to {projection.leanPerWeek.high.toFixed(2)} kg a week</span><span className="row-hint">Typical range for “{EXPERIENCE_LABELS[input.experience]}”, scaled by effort and slower while losing weight. Never above the range.</span></li>
              <li><span className="row-title">Fat: {projection.fatPerWeek.likely.toFixed(2)} kg a week, give or take 20%</span><span className="row-hint">Scale change minus lean change. Never below {projection.fatFloorPct}% body fat.</span></li>
              <li><span className="row-title">The drawing</span><span className="row-hint">Average proportions for your height, lean and fat mass. A guide, not a photo of the future.</span></li>
            </ol>
          )}
        </>
      ) : (
        <p className="muted">{estimate.ok ? 'Set your training experience in Settings to see the next 12 weeks.' : `The next 12 weeks unlock after ${MIN_DAYS} days of food and ${MIN_DAYS} weigh-ins in 4 weeks. You have ${estimate.foodDays} and ${estimate.weighIns}.`}</p>
      )}
    </section>
  )
}

// "Squat 110 kg: 6–11 weeks", from how each lift in the program has been moving
function Lifts({ data }: { data: Insights }) {
  const unit = useApp().weightUnit
  const ids = [...new Set((data.program?.workouts ?? []).flatMap((w) => w.slots.map((s) => s.exerciseId)))]
  const rows = ids.flatMap((id) => {
    const points: LiftPoint[] = data.history.flatMap((w) => {
      const sets = w.sets.filter((s) => s.exerciseKey === id && s.kind !== 'timed' && (s.done ?? 0) > 0)
      return sets.length > 0 ? [{ date: w.performedAt, weightG: Math.max(...sets.map((s) => s.weightG)) }] : []
    })
    const last = [...points].sort((a, b) => b.date.localeCompare(a.date))[0]
    if (!last || last.weightG === 0) return []
    const big = findExercise(id)?.equipment === 'barbell' && findExercise(id)?.type === 'compound'
    const target = nextTarget(last.weightG, toGrams(unit === 'kg' ? (big ? 10 : 5) : big ? 20 : 10, unit))
    const p = projectLift(points, target, data.today)
    return p ? [{ id, target, p }] : []
  })
  if (rows.length === 0) return null
  return (
    <section className="card">
      <h2>Where your lifts are heading</h2>
      <ul className="list inset">
        {rows.map(({ id, target, p }) => (
          <li className="list-row" key={id}>
            <span className="grow">
              <span className="row-title">{exerciseName(id)} {formatWeight(target, unit)}</span>
              <span className="row-hint">+{formatWeight(p.perWeekG, unit)} a week over {p.sessions} sessions</span>
            </span>
            <span className="row-value">{p.weeksFast === p.weeksSlow ? p.weeksFast : `${p.weeksFast}–${p.weeksSlow}`} {p.weeksSlow === 1 ? 'week' : 'weeks'}</span>
          </li>
        ))}
      </ul>
      <p className="muted small-note">From your last 12 weeks, with the rate 25% faster or slower. Lifts that aren't going up are left out.</p>
    </section>
  )
}
