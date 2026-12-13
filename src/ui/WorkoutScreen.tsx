import { useEffect, useState } from 'react'
import {
  EXERCISES,
  WORKOUTS,
  formatKg,
  nextTapValue,
  nextWorkoutType,
  repsForSave,
  stateAfterSession,
  type ExerciseKey,
  type WorkoutType,
} from '../domain/program'
import { restSecondsFor } from '../domain/restTimer'
import { loadLastWorkoutType, loadStates, saveWorkout, type StateMap } from '../data/workouts'
import { clearDraft, readDraft, writeDraft, type Entry, type Session } from '../data/draft'
import { ExerciseDemo } from './ExerciseDemo'
import { RestTimer } from './RestTimer'
import { errorMessage } from './errorMessage'

const WEIGHT_STEP_G = 2500
const MIN_WEIGHT_G = 20000 // the empty bar

function newSession(type: WorkoutType, states: StateMap): Session {
  const entries: Partial<Record<ExerciseKey, Entry>> = {}
  for (const key of WORKOUTS[type]) {
    const def = EXERCISES[key]
    entries[key] = {
      weightG: states[key]?.workingWeightG ?? def.startWeightG,
      taps: Array.from({ length: def.sets }, () => null),
    }
  }
  // The id is created on the phone, so a retried save can never create a second workout
  return { workoutId: crypto.randomUUID(), type, entries, restEndsAt: null, startedAt: Date.now() }
}

export function WorkoutScreen() {
  const [reloadKey, setReloadKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [states, setStates] = useState<StateMap>({})
  const [session, setSession] = useState<Session | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [openDemo, setOpenDemo] = useState<ExerciseKey | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [loadedStates, lastType] = await Promise.all([loadStates(), loadLastWorkoutType()])
        if (cancelled) return
        setStates(loadedStates)
        setSession(readDraft() ?? newSession(nextWorkoutType(lastType), loadedStates))
      } catch (err) {
        if (!cancelled) setError(errorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // Save every change on the phone, so closing the app mid-workout loses nothing
  useEffect(() => {
    if (session) writeDraft(session)
  }, [session])

  function changeWeight(key: ExerciseKey, deltaG: number) {
    setSession((prev) => {
      const entry = prev?.entries[key]
      if (!prev || !entry) return prev
      const weightG = Math.max(MIN_WEIGHT_G, entry.weightG + deltaG)
      return { ...prev, entries: { ...prev.entries, [key]: { ...entry, weightG } } }
    })
  }

  function tapSet(key: ExerciseKey, index: number) {
    const now = Date.now()
    setSession((prev) => {
      const entry = prev?.entries[key]
      if (!prev || !entry) return prev
      const target = EXERCISES[key].reps
      const value = nextTapValue(entry.taps[index] ?? null, target)
      const taps = entry.taps.map((t, i) => (i === index ? value : t))
      // Store when rest ENDS: iOS pauses JavaScript in the background, the end time survives that
      const restEndsAt = value === null ? prev.restEndsAt : now + restSecondsFor(value, target) * 1000
      return { ...prev, restEndsAt, entries: { ...prev.entries, [key]: { ...entry, taps } } }
    })
  }

  async function finish() {
    if (!session || saving) return
    setNotice(null)
    const planned = WORKOUTS[session.type]
    const done = planned.flatMap((key) => {
      const entry = session.entries[key]
      return entry && entry.taps.some((t) => t !== null) ? [{ key, entry }] : []
    })
    if (done.length === 0) {
      setError('Log at least one set first.')
      return
    }
    if (
      done.length < planned.length &&
      !window.confirm('Some exercises have no sets logged and will be skipped. Finish anyway?')
    ) {
      return
    }

    setSaving(true)
    setError(null)
    try {
      await saveWorkout(
        session.workoutId,
        session.type,
        done.map(({ key, entry }) => ({ exerciseKey: key, weightG: entry.weightG, reps: repsForSave(entry.taps) })),
        done.map(({ key, entry }) => ({
          exerciseKey: key,
          state: stateAfterSession(states[key], entry.weightG, entry.taps, key),
        })),
      )
      clearDraft()
      setSession(null)
      setNotice(`Workout saved. Next time: Workout ${nextWorkoutType(session.type)}.`)
      setLoading(true)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(`Couldn't save: ${errorMessage(err)}. Your workout is kept on this phone, tap Finish to try again.`)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="muted">Loading…</p>

  if (!session) {
    return (
      <>
        {error && <p className="error">{error}</p>}
        <button
          className="primary"
          onClick={() => {
            setError(null)
            setLoading(true)
            setReloadKey((k) => k + 1)
          }}
        >
          Try again
        </button>
      </>
    )
  }

  return (
    <>
      {notice && <p className="notice">{notice}</p>}
      {session.restEndsAt !== null && (
        <RestTimer
          endsAt={session.restEndsAt}
          onDismiss={() => setSession((prev) => prev && { ...prev, restEndsAt: null })}
        />
      )}
      <h1>Workout {session.type}</h1>

      {WORKOUTS[session.type].map((key) => {
        const entry = session.entries[key]
        if (!entry) return null
        const def = EXERCISES[key]
        return (
          <section className="card" key={key}>
            <div className="card-head">
              <h2>{def.name}</h2>
              <span className="muted">{def.sets}×{def.reps}</span>
            </div>
            <div className="weight-row">
              <button className="ghost" onClick={() => changeWeight(key, -WEIGHT_STEP_G)} aria-label={`Lower ${def.name} weight`}>−</button>
              <span className="weight">{formatKg(entry.weightG)}</span>
              <button className="ghost" onClick={() => changeWeight(key, WEIGHT_STEP_G)} aria-label={`Raise ${def.name} weight`}>+</button>
            </div>
            <div className="sets">
              {entry.taps.map((reps, i) => (
                <button
                  key={i}
                  className={`set ${reps === null ? '' : reps >= def.reps ? 'done' : 'missed'}`}
                  onClick={() => tapSet(key, i)}
                  aria-label={`${def.name} set ${i + 1}`}
                >
                  {reps ?? ''}
                </button>
              ))}
            </div>
            <button className="link" onClick={() => setOpenDemo(openDemo === key ? null : key)}>
              {openDemo === key ? 'Hide demo' : 'How to do it'}
            </button>
            {openDemo === key && <ExerciseDemo demoId={def.demoId} name={def.name} />}
          </section>
        )
      })}

      {error && <p className="error">{error}</p>}
      <button className="primary" onClick={() => void finish()} disabled={saving}>
        {saving ? 'Saving…' : 'Finish workout'}
      </button>
    </>
  )
}