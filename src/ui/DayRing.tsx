import { useEffect, useState } from 'react'
import { loadDayStartHour } from '../data/food'
import { loadFoodDay, type FoodDay } from '../data/foodDay'
import { dayFor, status, type Status } from '../domain/nutrition'
import { loadRecentItems } from '../data/insights'
import { fillGap, frequentPortions, type Portion } from '../domain/gapFill'
import { addDays } from '../domain/trend'
import { useApp } from './appContext'

const STATUS_TEXT: Record<Status, string> = { under: 'Under target', on: 'On target', over: 'Over target' }

export function Ring({ value, target, label, unit }: { value: number; target: number; label: string; unit: string }) {
  const r = 30
  const c = 2 * Math.PI * r
  const frac = target > 0 ? Math.min(1, value / target) : 0
  const s = status(value, target)
  return (
    <div className="ring-wrap">
      <svg viewBox="0 0 76 76" className="ring" aria-hidden="true">
        <circle cx="38" cy="38" r={r} className="ring-track" />
        <circle cx="38" cy="38" r={r} className={`ring-fill ${s}`} strokeDasharray={`${frac * c} ${c}`} transform="rotate(-90 38 38)" />
      </svg>
      <div className="ring-text">
        <span className="ring-value">{Math.round(value)}</span>
        <span className="row-hint">/ {Math.round(target)} {unit}</span>
      </div>
      <span className="row-hint center">{label}</span>
    </div>
  )
}

// Today tab: calories and protein so far, against the target that applies today
export function DayRing() {
  const app = useApp()
  const [day, setDay] = useState<FoodDay | null>(null)
  const [portions, setPortions] = useState<Portion[]>([])

  useEffect(() => {
    let cancelled = false
    loadDayStartHour()
      .then((h) => loadFoodDay(dayFor(new Date(), h)))
      .then((d) => {
        if (cancelled) return
        setDay(d)
        void loadRecentItems(addDays(d.day, -30)).then((items) => { if (!cancelled) setPortions(frequentPortions(items)) }).catch(() => undefined)
      })
      .catch(() => { /* the Food tab shows errors; Today stays calm */ })
    return () => { cancelled = true }
  }, [])

  if (!day) return null
  if (!day.target) {
    return (
      <button className="card choice-card" onClick={() => app.open('goal')}>
        <span className="row-title">Set your calorie and protein targets</span>
        <span className="row-hint">Calculated from your profile and weigh-ins, with the formula shown</span>
      </button>
    )
  }
  const left = day.target.kcal - day.totals.kcal
  const proteinLeft = day.target.proteinG - day.totals.proteinG
  const ideas = fillGap(portions, proteinLeft, left)
  return (
    <>
    <button className="card ring-card" onClick={() => app.open('food')} aria-label="Open food log">
      <div className="rings">
        <Ring value={day.totals.kcal} target={day.target.kcal} label="Calories" unit="kcal" />
        <Ring value={day.totals.proteinG} target={day.target.proteinG} label="Protein" unit="g" />
      </div>
      <p className="muted center">
        {STATUS_TEXT[status(day.totals.kcal, day.target.kcal)]} ·{' '}
        {left >= 0 ? `${Math.round(left)} kcal left` : `${Math.round(-left)} kcal over`} ·{' '}
        {proteinLeft > 0 ? `${Math.round(proteinLeft)} g protein to go` : 'protein done'}
      </p>
    </button>
    {ideas.length > 0 && (
      <section className="card">
        <p className="row-title">To reach your protein today</p>
        <ul className="mini-log">
          {ideas.map((i) => <li key={i.name}><span>{i.name} <span className="muted">{i.amount}</span></span><span className="muted">{Math.round(i.proteinG)} g · {i.kcal} kcal</span></li>)}
        </ul>
        <p className="muted small-note">Picked from foods you often eat, within the calories you have left.</p>
      </section>
    )}
    </>
  )
}
