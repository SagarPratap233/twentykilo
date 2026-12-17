import { useEffect, useState } from 'react'
import { loadWeights } from '../data/body'
import { saveTarget } from '../data/targets'
import { saveProfile } from '../data/account'
import { ageOn, GOAL_LABELS, type Goal } from '../domain/profile'
import { DEFAULT_ACTIVITY, DEFAULT_RATE, manualWarning, macroKcal, RATE_CHOICES, suggestTargets, type TargetInputs } from '../domain/targets'
import { localDate, smoothWeights } from '../domain/trend'
import { formatWeight } from '../domain/units'
import { NumberField } from './fields'
import { Chevron, Icon, Segmented } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const ratePct = (r: number) => `${r > 0 ? '+' : ''}${(r * 100).toFixed(2).replace(/0$/, '')}%`

export function GoalScreen({ onDone }: { onDone: () => void }) {
  const app = useApp()
  const p = app.profile
  const [trendG, setTrendG] = useState<number | null | undefined>(undefined)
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
    loadWeights()
      .then((w) => { if (!cancelled) setTrendG(smoothWeights(w).at(-1)?.trendG ?? null) })
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [])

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
  if (trendG === undefined) return <>{header}<p className="muted">Loading…</p></>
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

  const inputs: TargetInputs = {
    sex: p.sex, ageYears: age, heightCm: p.heightMm / 10, weightKg: trendG / 1000,
    leanMassKg: null, bodyFatPct: null, activityFactor: DEFAULT_ACTIVITY, goal, ratePerWeek: rate,
  }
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
                  {p.sex}, {age} years, {p.heightMm / 10} cm, trend weight {formatWeight(trendG, 'kg')}, activity {DEFAULT_ACTIVITY} (light activity plus lifting; steps will refine this)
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

      <section className="card muted-card">
        <h2>Adaptive suggestions</h2>
        <p className="muted">After 14 days of weigh-ins and food logs, TwentyKilo will compare your real trend with the plan and suggest adjustments. Coming in a later update.</p>
      </section>

      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy || (warning !== null && !confirmLow)} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save targets'}
      </button>
    </>
  )
}
