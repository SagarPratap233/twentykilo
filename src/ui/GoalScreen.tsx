import { useEffect, useState } from 'react'
import { loadInsights, type Insights } from '../data/insights'
import { saveTarget } from '../data/targets'
import { saveProfile } from '../data/account'
import { adaptiveProposal, estimateMaintenance, MIN_DAYS } from '../domain/energy'
import { currentReport } from '../domain/bca'
import { ageOn, GOAL_LABELS, type Goal } from '../domain/profile'
import { DEFAULT_ACTIVITY, DEFAULT_RATE, manualWarning, macroKcal, RATE_CHOICES, suggestTargets, targetOn, type TargetInputs } from '../domain/targets'
import { localDate, smoothWeights } from '../domain/trend'
import { formatWeight } from '../domain/units'
import { NumberField } from './fields'
import { Chevron, Icon, Segmented, ToggleRow } from './kit'
import { targetInputs } from './targetInputs'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const ratePct = (r: number) => `${r > 0 ? '+' : ''}${(r * 100).toFixed(2).replace(/0$/, '')}%`

export function GoalScreen({ onDone }: { onDone: () => void }) {
  const app = useApp()
  const p = app.profile
  const [data, setData] = useState<Insights | null>(null)
  const [measured, setMeasured] = useState(false) // use real energy use from the logs instead of BMR × activity
  const [goal, setGoal] = useState<Goal>(p.goal ?? 'maintain')
  const [rate, setRate] = useState(DEFAULT_RATE[p.goal ?? 'maintain'])
  const [mode, setMode] = useState<'suggested' | 'manual'>('suggested')
  const [showHow, setShowHow] = useState(false)
  const [manual, setManual] = useState({ kcal: 2000, proteinG: 150, fatG: 60, carbsG: 200 })
  const [confirmLow, setConfirmLow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now] = useState(() => new Date())

  useEffect(() => {
    let cancelled = false
    loadInsights()
      .then((d) => {
        if (cancelled) return
        setData(d)
        const target = targetOn(d.targets, d.today)
        const known = targetInputs(p, d)
        setMeasured(target?.measured === true || (known !== null && adaptiveProposal(d.weights, d.intake, target, known, d.today) !== null))
      })
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [p])

  const trendG = data ? (smoothWeights(data.weights).at(-1)?.trendG ?? null) : undefined
  const age = p.dateOfBirth ? ageOn(p.dateOfBirth, now) : null
  const missing = [
    !p.sex && 'your sex (Settings → Profile)',
    age === null && 'your date of birth (Settings → Profile)',
    !p.heightMm && 'your height (Settings → Profile)',
    trendG === null && 'a weigh-in (Today tab)',
  ].filter(Boolean) as string[]

  const header = (
    <header className="page-head">
      <button className="icon-btn" onClick={onDone} aria-label="Back"><Icon name="back" /></button>
      <h1 className="title-lg grow">Targets</h1>
    </header>
  )
  if (!data || trendG === undefined) return <>{header}{error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>}</>
  if (missing.length > 0 || !p.sex || age === null || !p.heightMm || trendG === null) {
    return (
      <>
        {header}
        <section className="card">
          <h2>A few things first</h2>
          <p className="muted">Targets are calculated from your body. Add {missing.join(', ')}, then come back.</p>
          <button className="primary" onClick={() => app.open(trendG === null ? 'workout' : 'settings')}>{trendG === null ? 'Go to Today' : 'Open Settings'}</button>
        </section>
      </>
    )
  }

  const known = targetInputs(p, data)!
  const estimate = estimateMaintenance(data.weights, data.intake, data.today)
  const useMeasured = measured && estimate.ok
  const inputs: TargetInputs = { ...known, goal, ratePerWeek: rate, measuredTdeeKcal: useMeasured ? estimate.maintenance : null }
  const report = currentReport(data.reports, data.today)
  const s = suggestTargets(inputs)
  const warning = mode === 'manual' ? manualWarning(manual.kcal, p.sex, s.bmr) : null
  const manualMismatch = mode === 'manual' ? Math.abs(macroKcal(manual) - manual.kcal) : 0

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const chosen = mode === 'suggested' ? s : manual
      await saveTarget(
        app.userId,
        { effectiveFrom: localDate(), method: mode === 'suggested' ? 'calculated' : 'manual', kcal: chosen.kcal, proteinG: chosen.proteinG, fatG: chosen.fatG, carbsG: chosen.carbsG },
        { ...inputs, bmr: s.bmr, tdee: s.tdee, floor: s.floor },
        warning !== null && confirmLow,
      )
      if (goal !== p.goal) {
        await saveProfile(app.userId, { goal })
        app.setProfile({ ...p, goal })
      }
      onDone()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <>
      {header}
      <section className="card">
        <label className="field">
          Goal
          <select value={goal} onChange={(e) => { const g = e.target.value as Goal; setGoal(g); setRate(DEFAULT_RATE[g]) }}>
            {(Object.keys(GOAL_LABELS) as Goal[]).map((g) => <option key={g} value={g}>{GOAL_LABELS[g]}</option>)}
          </select>
        </label>
        {RATE_CHOICES[goal].length > 1 && (
          <label className="field">
            Rate
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
              {RATE_CHOICES[goal].map((r) => (
                <option key={r} value={r}>
                  {ratePct(r)} of body weight a week ({formatWeight(Math.round(Math.abs(r) * trendG), app.weightUnit)})
                </option>
              ))}
            </select>
          </label>
        )}
        <Segmented label="Target source" value={mode} options={[{ id: 'suggested', label: 'Use suggested' }, { id: 'manual', label: 'Set my own' }]} onChange={setMode} />
      </section>

      {mode === 'suggested' ? (
        <section className="card">
          <div className="macro-grid">
            <div><span className="stat">{s.kcal}</span><span className="row-hint">kcal</span></div>
            <div><span className="stat">{s.proteinG}<small>g</small></span><span className="row-hint">Protein</span></div>
            <div><span className="stat">{s.carbsG}<small>g</small></span><span className="row-hint">Carbs</span></div>
            <div><span className="stat">{s.fatG}<small>g</small></span><span className="row-hint">Fat</span></div>
          </div>
          {s.raisedToFloor && <p className="warn">Raised to your safe minimum of {s.kcal} kcal. A slower rate gets you there more safely.</p>}
          <button className="row-button" onClick={() => setShowHow(!showHow)} aria-expanded={showHow}>
            <span className="row-title grow">How this is calculated</span>
            <Chevron open={showHow} />
          </button>
          {showHow && (
            <ol className="how-list">
              {s.steps.map((st) => (
                <li key={st.label}>
                  <span className="row-title">{st.label}: <strong>{st.value}</strong></span>
                  <span className="row-hint">{st.detail}</span>
                </li>
              ))}
              <li>
                <span className="row-title">Inputs</span>
                <span className="row-hint">
                  {p.sex}, {age} years, {p.heightMm / 10} cm, trend weight {formatWeight(trendG, 'kg')}
                  {report && `, body fat ${report.bodyFatPct}% from your report of ${new Date(report.date).toLocaleDateString()}`}
                  {useMeasured ? `, energy use measured over ${estimate.days} days` : `, activity ${DEFAULT_ACTIVITY} (light activity plus lifting)`}
                </span>
              </li>
            </ol>
          )}
        </section>
      ) : (
        <section className="card">
          <div className="grid2">
            <NumberField label="Calories (kcal)" value={manual.kcal} min={800} max={6000} onChange={(kcal) => { setManual({ ...manual, kcal }); setConfirmLow(false) }} />
            <NumberField label="Protein (g)" value={manual.proteinG} min={0} max={500} onChange={(proteinG) => setManual({ ...manual, proteinG })} />
            <NumberField label="Carbs (g)" value={manual.carbsG} min={0} max={1000} onChange={(carbsG) => setManual({ ...manual, carbsG })} />
            <NumberField label="Fat (g)" value={manual.fatG} min={0} max={400} onChange={(fatG) => setManual({ ...manual, fatG })} />
          </div>
          {manualMismatch > 50 && <p className="muted small">Your macros add up to {macroKcal(manual)} kcal, not {manual.kcal}.</p>}
          {warning && (
            <div className="error-box">
              <p className="error">{warning}</p>
              <label className="check">
                <input type="checkbox" checked={confirmLow} onChange={(e) => setConfirmLow(e.target.checked)} />
                I understand and want this target anyway
              </label>
            </div>
          )}
        </section>
      )}

      {estimate.ok ? (
        <ul className="list card-list">
          <li><ToggleRow label={`Use my measured energy use: ${estimate.maintenance.toLocaleString()} kcal`} hint={`From ${estimate.foodDays} days of food and ${estimate.weighIns} weigh-ins. The sums are in Progress → Trends.`} checked={measured} onChange={setMeasured} /></li>
        </ul>
      ) : (
        <p className="muted small-note">After {MIN_DAYS} days of food logs and {MIN_DAYS} weigh-ins, TwentyKilo can work out your real energy use and suggest a better target. So far: {estimate.foodDays} and {estimate.weighIns}.</p>
      )}

      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy || (warning !== null && !confirmLow)} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save targets'}
      </button>
    </>
  )
}
