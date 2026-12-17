import { useEffect, useMemo, useState } from 'react'
import { findExercise } from '../domain/catalog'
import { formatDuration, summarizeSets } from '../domain/summary'
import { deleteWorkout, loadHistory, type HistoryWorkout, type SetRow } from '../data/workouts'
import { Segmented } from './kit'
import { useUnit } from './appContext'
import { errorMessage } from './errorMessage'

type View = 'list' | 'calendar' | 'notes'

const PAGE = 50 // workouts per page

function groupByExercise(sets: SetRow[]): { key: string; sets: SetRow[] }[] {
  const groups: { key: string; sets: SetRow[] }[] = []
  for (const s of sets) {
    const last = groups[groups.length - 1]
    if (last && last.key === s.exerciseKey) last.sets.push(s)
    else groups.push({ key: s.exerciseKey, sets: [s] })
  }
  return groups
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

export function HistoryScreen() {
  const [view, setView] = useState<View>('list')
  const [items, setItems] = useState<HistoryWorkout[] | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const unit = useUnit()

  useEffect(() => {
    let cancelled = false
    loadHistory(PAGE)
      .then((data) => {
        if (cancelled) return
        setItems(data)
        setHasMore(data.length === PAGE)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function loadMore() {
    if (!items) return
    setLoadingMore(true)
    try {
      const older = await loadHistory(PAGE, items.length)
      setItems([...items, ...older.filter((w) => !items.some((x) => x.id === w.id))])
      setHasMore(older.length === PAGE)
    } catch (err) {
      setDeleteError(errorMessage(err))
    } finally {
      setLoadingMore(false)
    }
  }

  async function remove(w: HistoryWorkout) {
    if (!window.confirm(`Delete ${w.name} from ${shortDate(w.performedAt)}? This can't be undone, and weights already increased won't be lowered.`)) return
    setDeleting(w.id)
    setDeleteError(null)
    try {
      await deleteWorkout(w.id)
      setItems((prev) => prev?.filter((x) => x.id !== w.id) ?? prev)
    } catch (err) {
      // Keep the list on screen; only this delete failed
      setDeleteError(`Couldn't delete ${w.name}: ${errorMessage(err)}`)
    } finally {
      setDeleting(null)
    }
  }

  const header = (
    <>
      <h1>History</h1>
      <Segmented
        label="History view"
        value={view}
        onChange={setView}
        options={[{ id: 'list', label: 'List' }, { id: 'calendar', label: 'Calendar' }, { id: 'notes', label: 'Notes' }]}
      />
    </>
  )

  if (error) return <>{header}<p className="error">{error}</p></>
  if (!items) return <>{header}<p className="muted">Loading…</p></>
  if (items.length === 0) {
    return (
      <>
        {header}
        <div className="empty"><p>No workouts yet. Your first one will show up here.</p></div>
      </>
    )
  }

  return (
    <>
      {header}
      {deleteError && <p className="error" role="alert">{deleteError}</p>}
      {view === 'list' &&
        items.map((w) => (
          <section className="card history-card" key={w.id}>
            <div className="history-head">
              <span>{w.name}</span>
              <span>{shortDate(w.performedAt)}</span>
            </div>
            <ul className="list">
              {groupByExercise(w.sets).map((g, i) => (
                <li className="list-row" key={`${g.key}-${i}`}>
                  <span className="row-title grow">{findExercise(g.key)?.name ?? g.key}</span>
                  <span className="row-value">
                    {summarizeSets(g.sets.map((s) => ({ weightG: s.weightG, reps: s.done, timed: s.kind === 'timed', group: s.kind })), unit)}
                  </span>
                </li>
              ))}
            </ul>
            {w.notes && <p className="history-note">{w.notes}</p>}
            <div className="row between">
              <span className="muted">{w.durationS ? formatDuration(w.durationS) : ''}</span>
              <button className="link danger-text small-link" disabled={deleting === w.id} onClick={() => void remove(w)}>
                {deleting === w.id ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </section>
        ))}
      {view === 'calendar' && <Calendar workouts={items} />}
      {view === 'notes' && <Notes workouts={items} />}
      {hasMore && (
        <button className="ghost" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? 'Loading…' : 'Load older workouts'}
        </button>
      )}
    </>
  )
}

// One month grid per month, newest first, with training days filled in
function Calendar({ workouts }: { workouts: HistoryWorkout[] }) {
  const trained = useMemo(() => new Set(workouts.map((w) => dayKey(new Date(w.performedAt)))), [workouts])
  const [today] = useState(() => new Date())
  const oldest = new Date(workouts[workouts.length - 1]?.performedAt ?? today)
  const months: Date[] = []
  for (let m = new Date(today.getFullYear(), today.getMonth(), 1); m >= new Date(oldest.getFullYear(), oldest.getMonth(), 1); m = new Date(m.getFullYear(), m.getMonth() - 1, 1)) {
    months.push(m)
  }
  const weekdayNames = Array.from({ length: 7 }, (_, i) => new Date(2026, 1, 1 + i).toLocaleDateString(undefined, { weekday: 'narrow' })) // 1 Feb 2026 is a Sunday

  return (
    <>
      {months.map((month) => {
        const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
        const lead = month.getDay()
        const count = [...trained].filter((k) => k.startsWith(`${month.getFullYear()}-${month.getMonth()}-`)).length
        return (
          <section className="month" key={month.toISOString()}>
            <div className="month-head">
              <h2>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
              <span className="muted">{count} {count === 1 ? 'workout' : 'workouts'}</span>
            </div>
            <div className="cal-grid" role="grid">
              {weekdayNames.map((d, i) => <span className="cal-dow" key={i}>{d}</span>)}
              {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} />)}
              {Array.from({ length: daysInMonth }, (_, i) => {
                const date = new Date(month.getFullYear(), month.getMonth(), i + 1)
                const key = dayKey(date)
                const classes = ['cal-day']
                if (trained.has(key)) classes.push('trained')
                if (key === dayKey(today)) classes.push('today')
                if (date > today) classes.push('future')
                return (
                  <span className={classes.join(' ')} key={key} aria-label={trained.has(key) ? `${date.toDateString()}: trained` : undefined}>
                    {i + 1}
                  </span>
                )
              })}
            </div>
          </section>
        )
      })}
    </>
  )
}

function Notes({ workouts }: { workouts: HistoryWorkout[] }) {
  const withNotes = workouts.filter((w) => w.notes)
  if (withNotes.length === 0) return <div className="empty"><p>No notes yet. Tap "Note" during a workout to jot something down.</p></div>
  return (
    <ul className="list card-list">
      {withNotes.map((w) => (
        <li className="list-row stacked" key={w.id}>
          <span className="row-hint">{w.name} · {shortDate(w.performedAt)}</span>
          <span>{w.notes}</span>
        </li>
      ))}
    </ul>
  )
}
