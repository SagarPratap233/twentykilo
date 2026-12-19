import { useCallback, useEffect, useState } from 'react'
import { deleteEntry, flushQueue, loadDayStartHour, loadEntries, readTextQueue, type FoodEntry } from '../data/food'
import { loadFoodDay, type FoodDay } from '../data/foodDay'
import { loadWeights } from '../data/body'
import { dayFor, MEAL_LABELS, MEALS, mealAt, type Meal } from '../domain/nutrition'
import { addDays, losingTooFast, smoothWeights, localDate } from '../domain/trend'
import { Ring } from './DayRing'
import { MealBuilder } from './MealBuilder'
import { FoodHistory } from './FoodHistory'
import { RecipeBuilder } from './RecipeBuilder'
import { Icon } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

type Mode = { kind: 'day' } | { kind: 'add'; meal: Meal; start?: 'search' | 'text' | 'photo' | 'label'; repeat?: FoodEntry[] } | { kind: 'recipes' } | { kind: 'history' }

const dayLabel = (day: string, today: string) =>
  day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

export function FoodScreen({ onFocusChange }: { onFocusChange: (focused: boolean) => void }) {
  const app = useApp()
  const [dayStart, setDayStart] = useState<number | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [data, setData] = useState<FoodDay | null>(null)
  const [mode, setMode] = useState<Mode>({ kind: 'day' })
  const [error, setError] = useState<string | null>(null)
  const [fastLoss, setFastLoss] = useState(false)
  const [version, setVersion] = useState(0)
  const [queuedTexts, setQueuedTexts] = useState(() => readTextQueue().length)
  const [now] = useState(() => new Date())
  const today = dayStart === null ? null : dayFor(now, dayStart)

  useEffect(() => {
    let cancelled = false
    loadDayStartHour().then((h) => {
      if (cancelled) return
      setDayStart(h)
      setDay(dayFor(new Date(), h))
    })
    // Safety rail: losing faster than 1% a week for two weeks
    loadWeights(addDays(localDate(), -30))
      .then((w) => { if (!cancelled) setFastLoss(losingTooFast(smoothWeights(w), localDate())) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [])

  // Entries logged offline go up as soon as there is signal
  useEffect(() => {
    const sync = () => void flushQueue().then((n) => { if (n > 0) setVersion((v) => v + 1) })
    sync()
    window.addEventListener('online', sync)
    return () => window.removeEventListener('online', sync)
  }, [])

  useEffect(() => {
    if (!day) return
    let cancelled = false
    loadFoodDay(day)
      .then((d) => { if (!cancelled) setData(d) })
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [day, version])

  useEffect(() => { onFocusChange(mode.kind !== 'day') }, [mode.kind, onFocusChange])

  const close = useCallback(() => {
    setMode({ kind: 'day' })
    setVersion((v) => v + 1)
    setQueuedTexts(readTextQueue().length)
    window.scrollTo(0, 0)
  }, [])

  if (!app.consents.health) {
    return (
      <>
        <h1>Food</h1>
        <div className="card empty">
          <h2>Food logging is off</h2>
          <p>Logging food, weight and targets needs your consent to store health data.</p>
          <button className="primary" onClick={() => app.open('settings')}>Turn it on in Settings</button>
        </div>
      </>
    )
  }

  if (mode.kind === 'add' && day && dayStart !== null) {
    return <MealBuilder day={day} dayStart={dayStart} meal={mode.meal} start={mode.start} repeat={mode.repeat} onClose={close} />
  }
  if (mode.kind === 'recipes') return <RecipeBuilder onClose={close} />
  if (mode.kind === 'history') return <FoodHistory onClose={close} />

  async function remove(e: FoodEntry) {
    if (!window.confirm(`Delete this ${MEAL_LABELS[e.meal].toLowerCase()} entry?`)) return
    try {
      await deleteEntry(e.id)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function repeatYesterday(meal: Meal) {
    if (!day) return
    try {
      const prev = (await loadEntries(addDays(day, -1), addDays(day, -1))).filter((e) => e.meal === meal)
      if (prev.length === 0) return setError(`Nothing logged for ${MEAL_LABELS[meal].toLowerCase()} yesterday.`)
      setMode({ kind: 'add', meal, repeat: prev })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const nowMeal = mealAt(now)
  const ai = app.consents.ai

  return (
    <>
      <header className="page-head">
        <h1 className="grow">Food</h1>
        <button className="ghost small pill-btn" onClick={() => setMode({ kind: 'recipes' })}>Recipes</button>
      </header>

      {day && today && (
        <div className="day-nav">
          <button className="icon-btn" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}><Icon name="back" /></button>
          <span className="row-title">{dayLabel(day, today)}</span>
          <button className="icon-btn flip" aria-label="Next day" disabled={day >= today} onClick={() => setDay(addDays(day, 1))}><Icon name="back" /></button>
        </div>
      )}

      {fastLoss && (
        <div className="error-box" role="alert">
          <strong>You're losing weight faster than 1% a week</strong>
          <p className="muted">Your trend has dropped that fast two weeks running. That risks muscle loss: eat a little more, or review your target.</p>
          <button className="link" onClick={() => app.open('goal')}>Review targets</button>
        </div>
      )}
      {error && <p className="error">{error}</p>}

      {data && (data.target ? (
        <section className="card">
          <div className="rings">
            <Ring value={data.totals.kcal} target={data.target.kcal} label="Calories" unit="kcal" />
            <Ring value={data.totals.proteinG} target={data.target.proteinG} label="Protein" unit="g" />
          </div>
          <p className="muted center">Carbs {Math.round(data.totals.carbsG)} / {data.target.carbsG} g · Fat {Math.round(data.totals.fatG)} / {data.target.fatG} g</p>
          <button className="link center-self" onClick={() => app.open('goal')}>Change targets</button>
        </section>
      ) : (
        <button className="card choice-card" onClick={() => app.open('goal')}>
          <span className="row-title">Set your targets</span>
          <span className="row-hint">So the day shows calories and protein left</span>
        </button>
      ))}

      {ai ? (
        <>
          <button className="primary big" onClick={() => setMode({ kind: 'add', meal: nowMeal, start: 'text' })}>Describe what you ate</button>
          <div className="grid3">
            <button className="ghost" onClick={() => setMode({ kind: 'add', meal: nowMeal, start: 'search' })}>Search</button>
            <button className="ghost" onClick={() => setMode({ kind: 'add', meal: nowMeal, start: 'photo' })}>Photo</button>
            <button className="ghost" onClick={() => setMode({ kind: 'add', meal: nowMeal, start: 'label' })}>Label</button>
          </div>
        </>
      ) : (
        <div className="grid2">
          <button className="primary" onClick={() => setMode({ kind: 'add', meal: nowMeal, start: 'search' })}>Search food</button>
          <button className="ghost" onClick={() => void repeatYesterday(nowMeal)}>Repeat yesterday</button>
        </div>
      )}
      {queuedTexts > 0 && ai && (
        <button className="notice" onClick={() => setMode({ kind: 'add', meal: nowMeal, start: 'text' })}>
          {queuedTexts} meal{queuedTexts > 1 ? 's' : ''} typed offline, ready to read. Tap to review.
        </button>
      )}

      {data && MEALS.map((meal) => {
        const entries = data.entries.filter((e) => e.meal === meal)
        const kcal = entries.reduce((a, e) => a + e.totals.kcal, 0)
        return (
          <section key={meal} className="meal-block">
            <div className="upcoming-head">
              <h2 className="section-title flat">{MEAL_LABELS[meal]}</h2>
              <span className="muted">{kcal > 0 ? `${kcal} kcal` : ''}</span>
            </div>
            <ul className="list card-list">
              {entries.flatMap((e) =>
                e.items.map((item, i) => (
                  <li className="list-row" key={`${e.id}-${i}`}>
                    <span className="grow">
                      <span className="row-title">{item.name}</span>
                      <span className="row-hint">
                        {item.unit === 'g' ? `${item.grams} g` : `${item.quantity} ${item.unit}${item.grams > 0 ? ` · ${item.grams} g` : ''}`} · {Math.round(item.nutrients.proteinG)} g protein{e.pending ? ' · waiting to sync' : ''}
                      </span>
                    </span>
                    <span className="row-value">{item.nutrients.kcal} kcal</span>
                    {i === 0 && <button className="link danger-text small-link" aria-label={`Delete ${MEAL_LABELS[meal]} entry`} onClick={() => void remove(e)}>Delete</button>}
                  </li>
                )),
              )}
              <li className="list-row">
                <button className="row-button" onClick={() => setMode({ kind: 'add', meal, start: ai ? 'text' : 'search' })}>
                  <span className="row-title grow accent-text">+ Add to {MEAL_LABELS[meal].toLowerCase()}</span>
                </button>
                <button className="link small-link" aria-label={`Repeat yesterday's ${MEAL_LABELS[meal].toLowerCase()}`} onClick={() => void repeatYesterday(meal)}>Repeat</button>
              </li>
            </ul>
          </section>
        )
      })}
      <button className="card choice-card" onClick={() => setMode({ kind: 'history' })}>
        <span className="row-title">Add past meals from Excel</span>
        <span className="row-hint">Download a sheet, fill it in, upload it</span>
      </button>
    </>
  )
}
