import { useEffect, useState } from 'react'
import { loadInsights, type Insights } from '../data/insights'
import { saveProfile } from '../data/account'
import { estimateMaintenance, MIN_DAYS, projectGoal, type Estimate, type Projection } from '../domain/energy'
import { targetOn, type TargetRow } from '../domain/targets'
import { addDays, smoothWeights, type TrendPoint } from '../domain/trend'
import { formatWeight, weightNumber } from '../domain/units'
import { hasWeek, summarizeWeek } from '../domain/weekly'
import { WeeklyCard } from './InsightCards'
import { plannedPerWeek, workoutDays } from './targetInputs'
import { StoryCard } from './StoryCard'
import { WeightField } from './fields'
import { Chevron } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const day = (d: string, year = false) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })
const orFar = (d: string | null) => (d ? day(d, true) : 'over 2 years')

export function TrendsProgress() {
  const app = useApp()
  const unit = app.weightUnit
  const [data, setData] = useState<Insights | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editGoal, setEditGoal] = useState(false)
  const [goalG, setGoalG] = useState<number | null>(app.profile.goalWeightG)
  const [showHow, setShowHow] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadInsights().then((d) => { if (!cancelled) setData(d) }).catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [])

  if (!data) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>
  const { today } = data
  const points = smoothWeights(data.weights)
  const estimate = estimateMaintenance(data.weights, data.intake, today)
  const saved = app.profile.goalWeightG
  const projection = saved === null ? null : projectGoal(estimate, saved, today)
  const week = summarizeWeek({ weights: data.weights, intake: data.intake, targets: data.targets, workoutDays: workoutDays(data), planned: plannedPerWeek(data) }, today)

  async function saveGoal() {
    if (goalG !== null && (goalG < 30_000 || goalG > 300_000)) return setError('Enter a realistic goal weight.')
    setError(null)
    try {
      await saveProfile(app.userId, { goalWeightG: goalG })
      app.setProfile({ ...app.profile, goalWeightG: goalG })
      setEditGoal(false)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <>
      <StoryCard reports={data.reports} today={today} />
      {hasWeek(week) && <WeeklyCard week={week} />}

      <section className="card">
        <div className="card-head">
          <h2>Goal weight</h2>
          <button className="link small-link" onClick={() => { setGoalG(saved ?? points.at(-1)?.trendG ?? 70_000); setEditGoal(!editGoal) }}>{saved === null ? 'Set' : formatWeight(saved, unit)}</button>
        </div>
        {editGoal && (
          <>
            <WeightField label={`Goal weight (${unit})`} grams={goalG ?? 0} unit={unit} onChange={setGoalG} />
            <div className="row">
              <button className="primary small" onClick={() => void saveGoal()}>Save</button>
              {saved !== null && goalG !== null && <button className="link" onClick={() => setGoalG(null)}>Clear</button>}
            </div>
            {goalG === null && <p className="muted small">Save now to remove your goal weight.</p>}
          </>
        )}
        {error && <p className="error">{error}</p>}
        {saved === null && !editGoal && <p className="muted">Set a goal weight to see when you could reach it.</p>}
        {projection && <ProjectionText p={projection} e={estimate.ok ? estimate : null} foodDays={estimate.foodDays} weighIns={estimate.weighIns} />}
        {points.length > 1 && <WeightBand points={points.filter((p) => p.date >= addDays(today, -90))} projection={projection} estimate={estimate.ok ? estimate : null} goalG={saved} today={today} />}
        {estimate.ok && (
          <>
            <button className="row-button" onClick={() => setShowHow(!showHow)} aria-expanded={showHow}>
              <span className="row-title grow">How this is calculated</span><Chevron open={showHow} />
            </button>
            {showHow && <HowList e={estimate} p={projection} goalG={saved} />}
          </>
        )}
      </section>

      <section className="card">
        <h2>Calories, last 14 days</h2>
        <IntakeBars data={data} kind="kcal" unit="kcal" />
      </section>
      <section className="card">
        <h2>Protein, last 14 days</h2>
        <IntakeBars data={data} kind="proteinG" unit="g" />
      </section>
    </>
  )
}

function ProjectionText({ p, e, foodDays, weighIns }: { p: Projection; e: Estimate | null; foodDays: number; weighIns: number }) {
  const unit = useApp().weightUnit
  if (p.state === 'not_enough_data') {
    return <p className="muted">Not enough data yet. This needs {MIN_DAYS} days of food and {MIN_DAYS} weigh-ins in the last 4 weeks. You have {foodDays} and {weighIns}.</p>
  }
  if (p.state === 'reached') return <p className="ok">You're at your goal weight.</p>
  if (p.state === 'not_heading_there') return <p className="muted">Your weight is {e && Math.abs(e.ratePerWeekG) >= 50 ? `moving the other way (${formatWeight(e.ratePerWeekG, unit)} a week)` : 'holding steady'}, so there is no date to show.</p>
  return (
    <div className="stats">
      <div><span className="stat small">{orFar(p.best)}</span><span className="row-hint">Best case</span></div>
      <div><span className="stat small">{orFar(p.likely)}</span><span className="row-hint">Likely</span></div>
      <div><span className="stat small">{orFar(p.worst)}</span><span className="row-hint">Slower case</span></div>
    </div>
  )
}

const kg2 = (g: number) => (g / 1000).toFixed(2)

function HowList({ e, p, goalG }: { e: Estimate; p: Projection | null; goalG: number | null }) {
  const change = e.endG - e.startG
  return (
    <ol className="how-list">
      <li><span className="row-title">Average intake: {e.avgIntake} kcal</span><span className="row-hint">{e.foodDays} logged days, {day(e.from)} – {day(e.to)}. Days under 500 kcal are treated as unfinished.</span></li>
      <li><span className="row-title">Weight change: {kg2(change)} kg in {e.days} days</span><span className="row-hint">Straight line through {e.weighIns} weigh-ins: {kg2(e.startG)} → {kg2(e.endG)} kg</span></li>
      <li><span className="row-title">You use about {e.maintenance} kcal a day</span><span className="row-hint">{e.avgIntake} − ({kg2(change)} × 7,700 ÷ {e.days})</span></li>
      <li><span className="row-title">Rate: {kg2(e.ratePerWeekG)} kg a week</span><span className="row-hint">{kg2(change)} ÷ {e.days} × 7</span></li>
      {p?.state === 'dates' && goalG !== null && (
        <>
          <li><span className="row-title">Likely: {p.weeks.likely} weeks</span><span className="row-hint">({kg2(goalG)} − {kg2(e.endG)}) ÷ {kg2(e.ratePerWeekG)}</span></li>
          <li><span className="row-title">Best {p.weeks.best}, slower {p.weeks.worst} weeks</span><span className="row-hint">The same sum at {Math.round((1 + p.spread) * 100)}% and {Math.round((1 - p.spread) * 100)}% of that rate. You logged food on {Math.round(e.adherence * 100)}% of days; logging more narrows the range.</span></li>
        </>
      )}
    </ol>
  )
}

// Trend so far, then a band between the best and slower rates, stopping at the goal
function WeightBand({ points, projection, estimate, goalG, today }: { points: TrendPoint[]; projection: Projection | null; estimate: Estimate | null; goalG: number | null; today: string }) {
  const unit = useApp().weightUnit
  if (points.length < 2) return null
  const [W, H, L, B] = [320, 170, 34, 20]
  const num = (d: string) => Date.parse(d) / 86_400_000
  const p = projection?.state === 'dates' && estimate && goalG !== null ? projection : null
  const ahead = p ? Math.min(84, Math.ceil(p.weeks.worst * 7)) : 0
  const from = num(points[0]!.date)
  const to = num(today) + ahead
  const at = (factor: number, d: number) => {
    const g = estimate!.endG + (estimate!.ratePerWeekG / 7) * factor * d
    return estimate!.ratePerWeekG < 0 ? Math.max(goalG!, g) : Math.min(goalG!, g)
  }
  const steps = p ? Array.from({ length: 13 }, (_, i) => (ahead * i) / 12) : []
  const high = steps.map((d) => at(1 + p!.spread, d))
  const low = steps.map((d) => at(1 - p!.spread, d))
  const all = [...points.map((x) => x.trendG), ...high, ...low]
  const min = Math.min(...all) - 300
  const max = Math.max(...all) + 300
  const x = (d: number) => L + ((d - from) / Math.max(1, to - from)) * (W - L - 6)
  const y = (g: number) => 6 + ((max - g) / (max - min)) * (H - B - 6)
  const path = (ds: number[], gs: number[]) => ds.map((d, i) => `${x(num(today) + d)},${y(gs[i]!)}`)
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weight trend and projected range">
        {[max, (max + min) / 2, min].map((g) => (
          <g key={g}><line x1={L} x2={W} y1={y(g)} y2={y(g)} className="grid-line" /><text x={L - 4} y={y(g) + 3} textAnchor="end" className="axis-text">{weightNumber(Math.round(g / 100) * 100, unit)}</text></g>
        ))}
        {p && <polygon points={[...path(steps, high), ...path(steps, low).reverse()].join(' ')} className="band" />}
        {p && <polyline points={path(steps, steps.map((d) => at(1, d))).join(' ')} className="projected" />}
        <polyline points={points.map((q) => `${x(num(q.date))},${y(q.trendG)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <text x={L} y={H - 4} className="axis-text">{day(points[0]!.date)}</text>
        <text x={W} y={H - 4} textAnchor="end" className="axis-text">{day(addDays(today, ahead))}</text>
        {p && <text x={x(num(today))} y={H - 4} textAnchor="middle" className="axis-text">Today</text>}
      </svg>
      {p && <p className="muted small-note">Solid line: your weight trend. Shaded: the range from best to slower case; dashed: likely. It starts a little off the solid line because smoothing always runs a few days behind.</p>}
    </>
  )
}

// One bar a day against that day's target. Days with nothing logged stay empty.
function IntakeBars({ data, kind, unit }: { data: Insights; kind: 'kcal' | 'proteinG'; unit: string }) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(data.today, i - 13))
  const value = (d: string) => data.intake.find((x) => x.day === d)?.[kind] ?? 0
  const target = (d: string) => targetOn(data.targets, d)?.[kind as keyof Pick<TargetRow, 'kcal' | 'proteinG'>] ?? null
  const [picked, setPicked] = useState<string | null>(null)
  const logged = days.filter((d) => value(d) > 0)
  if (logged.length === 0) return <p className="muted">No food logged in the last two weeks.</p>
  const now = target(data.today)
  const max = Math.max(...days.map(value), now ?? 0) * 1.08
  const [W, H, L, B] = [320, 120, 34, 18]
  const slot = (W - L) / 14
  const y = (v: number) => 4 + (1 - v / max) * (H - B - 4)
  const show = picked ?? logged.at(-1)!
  const showTarget = target(show)
  const hit = logged.filter((d) => { const t = target(d); return t !== null && (kind === 'proteinG' ? value(d) >= t * 0.95 : Math.abs(value(d) / t - 1) <= 0.05) }).length
  return (
    <>
      <p className="muted" role="status"><strong>{day(show)}: {Math.round(value(show)).toLocaleString()} {unit}</strong>{showTarget !== null && ` of ${showTarget.toLocaleString()}`}</p>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${kind === 'kcal' ? 'Calories' : 'Protein'} by day`}>
        <line x1={L} x2={W} y1={y(0)} y2={y(0)} className="grid-line" />
        {days.map((d, i) => {
          const v = value(d)
          const top = y(v)
          const h = y(0) - top
          const r = Math.min(4, h)
          const left = L + i * slot + 2
          const w = slot - 4
          return (
            <g key={d} role="button" tabIndex={0} aria-label={`${day(d)}: ${Math.round(v)} ${unit}`} onClick={() => setPicked(d)} onPointerEnter={() => setPicked(d)} onKeyDown={(e) => { if (e.key === 'Enter') setPicked(d) }}>
              <rect x={L + i * slot} y={0} width={slot} height={H} fill="transparent" />
              {v > 0 && <path d={`M${left},${y(0)} V${top + r} Q${left},${top} ${left + r},${top} H${left + w - r} Q${left + w},${top} ${left + w},${top + r} V${y(0)} Z`} className={d === show ? 'bar picked' : 'bar'} />}
            </g>
          )
        })}
        {now !== null && <><line x1={L} x2={W} y1={y(now)} y2={y(now)} className="target-line" /><text x={L - 4} y={y(now) + 3} textAnchor="end" className="axis-text">{now}</text></>}
        <text x={L} y={H - 3} className="axis-text">{day(days[0]!)}</text>
        <text x={W} y={H - 3} textAnchor="end" className="axis-text">Today</text>
      </svg>
      {now !== null && <p className="muted small-note">{kind === 'proteinG' ? `Protein target reached on ${hit} of ${logged.length} logged days.` : `Within 5% of target on ${hit} of ${logged.length} logged days.`} Dashed line: your current target.</p>}
    </>
  )
}
