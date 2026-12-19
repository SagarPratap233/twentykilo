import { useEffect, useState } from 'react'
import { callAi, PRIVATE_AI } from '../data/ai'
import { dismiss, isDismissed, loadInsights, type Insights } from '../data/insights'
import { saveTarget } from '../data/targets'
import { exerciseName } from '../domain/catalog'
import { lowerTarget, stalledLifts, weightPlateau, CUT_STEP_KCAL } from '../domain/plateau'
import { adaptiveProposal } from '../domain/energy'
import { targetOn } from '../domain/targets'
import { smoothWeights } from '../domain/trend'
import { formatWeight } from '../domain/units'
import { hasWeek, observation, summarizeWeek, type WeekSummary } from '../domain/weekly'
import { plannedPerWeek, targetInputs, workoutDays } from './targetInputs'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const dayMonth = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

// Today tab: at most a few cards, each with one action. Nothing changes until it is tapped.
export function InsightCards() {
  const app = useApp()
  const [data, setData] = useState<Insights | null>(null)
  const [version, setVersion] = useState(0)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadInsights().then((d) => { if (!cancelled) setData(d) }).catch(() => { /* extras only: Today stays calm */ })
    return () => { cancelled = true }
  }, [version])

  if (!data) return null
  const { today } = data
  const hide = (card: string, days: number) => { dismiss(card, today, days); setVersion((v) => v + 1) }
  const target = targetOn(data.targets, today)
  const points = smoothWeights(data.weights)

  const week = summarizeWeek({
    weights: data.weights, intake: data.intake, targets: data.targets, workoutDays: workoutDays(data),
    planned: plannedPerWeek(data),
  }, today)
  const weekCard = `week-${week.from}`
  const isMonday = new Date(`${today}T12:00:00`).getDay() === 1
  const stalled = data.program ? stalledLifts(data.program, data.history).filter((s) => !isDismissed(`lift-${s.slotId}`, today)).slice(0, 2) : []
  const inputs = targetInputs(app.profile, data)
  const proposal = inputs && !isDismissed('adaptive', today) ? adaptiveProposal(data.weights, data.intake, target, inputs, today) : null
  // One calorie suggestion at a time: the measured one already covers a flat scale
  const flat = !proposal && target && !isDismissed('flat', today) && weightPlateau(points, app.profile.goal, today) ? target : null
  const lower = flat ? lowerTarget(flat, flat.floor ?? Infinity) : null

  async function applyLower() {
    if (!lower) return
    try {
      await saveTarget(app.userId, { ...lower, effectiveFrom: today, method: 'manual' }, { tdee: lower.tdee, floor: lower.floor, reason: 'weight flat for 3 weeks' }, false)
      dismiss('flat', today, 21) // give the change three weeks to show
      setMessage(`Target lowered to ${lower.kcal} kcal from today.`)
      setVersion((v) => v + 1)
    } catch (err) {
      setMessage(errorMessage(err))
    }
  }

  return (
    <>
      {message && <p className="notice" role="status">{message}</p>}
      {isMonday && hasWeek(week) && !isDismissed(weekCard, today) && <WeeklyCard week={week} onClose={() => hide(weekCard, 7)} />}
      {proposal && (
        <section className="card">
          <h2>Your targets may need a change</h2>
          <p className="muted">Your logs show you use about {proposal.estimate.maintenance.toLocaleString()} kcal a day, {Math.abs(proposal.gap)} {proposal.gap > 0 ? 'more' : 'less'} than your target assumes. That has held for two weeks.</p>
          <button className="primary" onClick={() => app.open('goal')}>See the new target ({proposal.suggestion.kcal} kcal)</button>
          <button className="link" onClick={() => hide('adaptive', 14)}>Keep my target</button>
        </section>
      )}
      {flat && (
        <section className="card">
          <h2>Weight hasn't moved in 3 weeks</h2>
          <p className="muted">{lower ? `Eating ${CUT_STEP_KCAL} kcal less a day, or walking more, usually gets it going again.` : 'Your calories are already close to the safe minimum, so walk more instead of eating less.'}</p>
          {lower && <button className="primary" onClick={() => void applyLower()}>Lower target to {lower.kcal} kcal</button>}
          <button className="link" onClick={() => hide('flat', 14)}>Not now</button>
        </section>
      )}
      {stalled.map((s) => (
        <section className="card" key={s.slotId}>
          <h2>{exerciseName(s.exerciseId)} is stuck</h2>
          <p className="muted">Missed three sessions in a row in {s.workout}. {s.lowered ? 'The next one starts 10% lighter. If it stalls again, try a different exercise for a few weeks.' : 'Drop the weight by about 10%, or try a different exercise for a few weeks.'}</p>
          <button className="ghost" onClick={() => app.open('programs')}>Open my program</button>
          <button className="link" onClick={() => hide(`lift-${s.slotId}`, 14)}>Got it</button>
        </section>
      ))}
    </>
  )
}

export function WeeklyCard({ week, onClose }: { week: WeekSummary; onClose?: () => void }) {
  const app = useApp()
  const [ai, setAi] = useState<string | null>(null)
  const useAi = PRIVATE_AI && app.consents.ai
  const goal = app.profile.goal

  // AI only words the numbers, once a week, and only on the private service. The text is kept on this phone.
  useEffect(() => {
    if (!useAi) return
    const key = `twentykilo:weekly:${week.from}`
    let cancelled = false
    async function word() {
      const saved = localStorage.getItem(key)
      if (saved) return saved
      const { data } = await callAi<{ observation: string }>('weekly_summary', {
        avg_kcal: week.avgKcal, target_kcal: week.targetKcal, protein_days_hit: week.proteinDays, food_days_logged: week.foodDays,
        workouts_done: week.workouts, workouts_planned: week.planned, weight_change_kg: week.weightChangeG === null ? null : Math.round(week.weightChangeG / 100) / 10, goal,
      })
      localStorage.setItem(key, data.observation)
      return data.observation
    }
    word().then((t) => { if (!cancelled) setAi(t) }).catch(() => { /* the numbers stand on their own */ })
    return () => { cancelled = true }
  }, [useAi, week, goal])

  const change = week.weightChangeG
  return (
    <section className="card">
      <div className="card-head">
        <h2>Last week</h2>
        <span className="muted">{dayMonth(week.from)} – {dayMonth(week.to)}</span>
      </div>
      <div className="stats two">
        <div><span className="stat">{week.avgKcal?.toLocaleString() ?? '–'}</span><span className="row-hint">kcal a day{week.targetKcal ? ` (target ${week.targetKcal.toLocaleString()})` : ''}</span></div>
        <div><span className="stat">{week.proteinDays === null ? '–' : `${week.proteinDays}/7`}</span><span className="row-hint">protein days hit</span></div>
        <div><span className="stat">{week.workouts}{week.planned !== null && `/${week.planned}`}</span><span className="row-hint">workouts</span></div>
        <div><span className="stat">{change === null ? '–' : `${change > 0 ? '+' : change < 0 ? '−' : ''}${formatWeight(Math.abs(change), app.weightUnit)}`}</span><span className="row-hint">weight trend</span></div>
      </div>
      <p className="muted">{ai ?? observation(week)}</p>
      {onClose && <button className="link" onClick={onClose}>Done</button>}
    </section>
  )
}
