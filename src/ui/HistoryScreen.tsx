import { useEffect, useState } from 'react'
import { EXERCISES, formatKg } from '../domain/program'
import { loadHistory, type HistoryItem } from '../data/workouts'
import { errorMessage } from './errorMessage'

export function HistoryScreen() {
  const [items, setItems] = useState<HistoryItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadHistory()
      .then((data) => {
        if (!cancelled) setItems(data)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) return <p className="error">{error}</p>
  if (!items) return <p className="muted">Loading…</p>

  return (
    <>
      <h1>History</h1>
      {items.length === 0 && <p className="muted">No workouts yet. Your first one will show up here.</p>}
      {items.map((w) => (
        <section className="card" key={w.id}>
          <div className="card-head">
            <h2>Workout {w.workoutType}</h2>
            <span className="muted">
              {new Date(w.performedAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
            </span>
          </div>
          {w.exercises.map((e) => (
            <p className="history-line" key={e.exerciseKey}>
              <span>{EXERCISES[e.exerciseKey].name}</span>
              <span>{formatKg(e.weightG)} · {e.reps.join('/')}</span>
            </p>
          ))}
        </section>
      ))}
    </>
  )
}
