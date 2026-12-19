import { useEffect, useMemo, useState } from 'react'
import { findExercise } from '../domain/catalog'
import { nextRotationIndex, pickWorkout, setCount, type Program, type Slot } from '../domain/programs'
import { addExtraSet, describeStructure, isHit, nextTapValue, planSets, progressSlot, replanKeepingExtras } from '../domain/sets'
import { platesPerSide, warmupSets } from '../domain/plates'
import { floorG, formatWeight, loadableStepG, roundToLoadable, weightNumber, type Equipment, type WeightUnit } from '../domain/units'
import { formatClock, restAfter, restFor } from '../domain/restTimer'
import { latestWorkingWeights } from '../domain/stats'
import { estimateDurationS, formatDuration, summarizeSets, upcomingWorkouts, type SummarySet } from '../domain/summary'
import { loadPrograms, loadSettings } from '../data/programs'
import { loadHistory, loadSlotStates, saveSession, type SetRow, type SlotStates } from '../data/workouts'
import { clearDraft, readDraft, writeDraft, type DraftSlot, type Session } from '../data/draft'
import { readPrefs } from '../data/prefs'
import { ExerciseDemo } from './ExerciseDemo'
import { RestTimer } from './RestTimer'
import { Chevron, Icon, Segmented } from './kit'
import { useWakeLock } from './useWakeLock'
import { useApp, useUnit } from './appContext'
import { MeasureCard, WeighInCard } from './BodyCards'
import { DayRing } from './DayRing'
import { InsightCards } from './InsightCards'
import { errorMessage } from './errorMessage'

function equipmentOf(slot: Slot): Equipment {
  return findExercise(slot.exerciseId)?.equipment ?? 'machine'
}

// Lightest weight this exercise can be loaded with (the empty bar for barbells: 20 kg / 45 lb)
function floorOf(slot: Slot, unit: WeightUnit): number {
  return floorG(unit, equipmentOf(slot))
}

// Smallest loadable jump for this exercise in the user's unit (2.5 kg / 5 lb on a barbell)
function stepFor(slot: Slot, unit: WeightUnit): number {
  return loadableStepG(unit, equipmentOf(slot))
}

function buildSession(program: Program, index: number, states: SlotStates, unit: WeightUnit): Session {
  const workout = program.workouts[index] ?? program.workouts[0]
  if (!workout) throw new Error('This program has no workouts.')
  const slots: DraftSlot[] = workout.slots.map((slot) => {
    // Rounded to what can be loaded in the user's unit, so switching kg ↔ lb never shows 132.28 lb
    const raw = states[slot.id]?.workingWeightG ?? slot.startWeightG
    const workingWeightG = Math.max(floorOf(slot, unit), roundToLoadable(raw, unit, equipmentOf(slot)))
    const planned = planSets(slot.structure, workingWeightG, stepFor(slot, unit), floorOf(slot, unit))
    return { slot, workingWeightG, planned, done: planned.map(() => null) }
  })
  // The id is created on the phone, so a retried save can never create a second workout
  return {
    workoutId: crypto.randomUUID(),
    programId: program.id,
    workoutIndex: program.workouts.indexOf(workout),
    workoutName: workout.name,
    slots,
    notes: '',
    restEndsAt: null,
    startedAt: Date.now(),
  }
}

// Warm-ups only make sense for barbell lifts heavier than the empty bar
function warmupsFor(ds: DraftSlot, unit: WeightUnit) {
  return equipmentOf(ds.slot) === 'barbell' && ds.slot.warmup ? warmupSets(ds.workingWeightG, unit) : []
}

function planSummary(ds: DraftSlot, unit: WeightUnit): string {
  const timed = ds.slot.structure.kind === 'timed'
  return summarizeSets(
    ds.planned.map((p): SummarySet => ({
      weightG: p.weightG,
      reps: p.target,
      timed,
      label: p.minTarget !== p.target ? `${p.minTarget}–${p.target}` : undefined,
      group: p.kind,
    })),
    unit,
  )
}

function sessionDuration(s: Session, fixedRestS: number | null, unit: WeightUnit): number {
  return estimateDurationS(
    s.slots.map((ds) => ({ sets: setCount(ds.slot.structure), restS: restFor(ds.slot.restS, fixedRestS), warmup: warmupsFor(ds, unit).length > 0 })),
  )
}

const longDate = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const shortTime = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

type Props = { onOpenPrograms: () => void; onFocusChange: (focused: boolean) => void }

export function WorkoutScreen({ onOpenPrograms, onFocusChange }: Props) {
  const [prefs] = useState(readPrefs)
  const unit = useUnit()
  const health = useApp().consents.health
  const [reloadKey, setReloadKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [program, setProgram] = useState<Program | null>(null)
  const [states, setStates] = useState<SlotStates>({})
  const [lastWeights, setLastWeights] = useState<Record<string, number>>({})
  const [pickedIndex, setPickedIndex] = useState(0)
  const [restDay, setRestDay] = useState(false)
  const [session, setSession] = useState<Session | null>(null) // the workout in progress, if any
  const [inSession, setInSession] = useState(false) // showing the full-screen workout
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())

  // Keeps "started N min ago" and the finish-time estimate current
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [programs, settings, loadedStates, history] = await Promise.all([
          loadPrograms(),
          loadSettings(),
          loadSlotStates(),
          loadHistory(30),
        ])
        if (cancelled) return
        const active = programs.find((p) => p.id === settings.activeProgramId) ?? null
        setProgram(active)
        setStates(loadedStates)
        setLastWeights(latestWorkingWeights(history))
        if (!active) return
        const pick = pickWorkout(active, settings.nextWorkoutIndex, new Date())
        setPickedIndex(pick.index)
        setRestDay(!pick.scheduledToday)
        // A half-finished workout comes straight back, exactly where you left it
        const draft = readDraft()
        if (draft && draft.programId === active.id) {
          setSession(draft)
          setInSession(true)
        }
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

  // The tab bar hides during a workout, like a full-screen mode
  useEffect(() => {
    onFocusChange(inSession)
    window.scrollTo(0, 0)
  }, [inSession, onFocusChange])

  useWakeLock(inSession && prefs.keepAwake)

  const preview = useMemo(
    () => (program && program.workouts.length > 0 ? buildSession(program, pickedIndex, states, unit) : null),
    [program, pickedIndex, states, unit],
  )

  function start() {
    if (!program) return
    if (session) {
      setInSession(true)
      return
    }
    setNotice(null)
    setError(null)
    setSession(buildSession(program, pickedIndex, states, unit))
    setInSession(true)
  }

  function discard() {
    if (!window.confirm('Discard this workout? Sets you logged will be lost.')) return
    clearDraft()
    setSession(null)
    setInSession(false)
  }

  async function finish() {
    if (!session || !program || saving) return
    const logged = session.slots.filter((s) => s.done.some((d) => d !== null))
    if (logged.length === 0) {
      setError('Log at least one set first.')
      return
    }
    if (logged.length < session.slots.length && !window.confirm('Exercises with no sets logged will be skipped. Finish anyway?')) {
      return
    }
    const now = Date.now()
    setSaving(true)
    setError(null)
    try {
      let position = 0
      const sets: SetRow[] = logged.flatMap((s) =>
        s.planned
          .map((set, i) => ({ set, done: s.done[i] ?? null }))
          .filter(({ set, done }) => !set.extra || done !== null) // an extra set you never did isn't history
          .map(({ set, done }) => ({
            slotId: s.slot.id,
            exerciseKey: s.slot.exerciseId,
            position: position++,
            kind: set.kind,
            weightG: set.weightG,
            target: set.target,
            done,
          })),
      )
      const newStates = logged.map((s) => {
        const prior = states[s.slot.id]
        // A weight changed by hand is a fresh start, so old failures don't count against it
        const failStreak = prior && prior.workingWeightG === s.workingWeightG ? prior.failStreak : 0
        return {
          slotId: s.slot.id,
          state: progressSlot(s.slot.structure, s.slot.progression, { workingWeightG: s.workingWeightG, failStreak }, s.planned, s.done, floorOf(s.slot, unit), { unit, equipment: equipmentOf(s.slot) }),
        }
      })
      await saveSession({
        workoutId: session.workoutId,
        programId: program.id,
        workoutName: session.workoutName,
        notes: session.notes.trim(),
        durationS: Math.min(86_400, Math.round((now - session.startedAt) / 1000)),
        sets,
        states: newStates,
        nextIndex: nextRotationIndex(program, session.workoutIndex),
      })
      clearDraft()
      setSession(null)
      setInSession(false)
      setNotice(`${session.workoutName} saved. Nice work!`)
      setLoading(true)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(`Couldn't save: ${errorMessage(err)}. Your workout is kept on this phone, tap Finish to try again.`)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <><h1>Today</h1><p className="muted">Loading…</p></>

  if (error && !program) {
    return (
      <>
        <h1>Today</h1>
        <p className="error">{error}</p>
        <button className="primary" onClick={() => { setError(null); setLoading(true); setReloadKey((k) => k + 1) }}>Try again</button>
      </>
    )
  }

  if (!program || !preview) {
    return (
      <>
        <h1>Today</h1>
        <div className="card empty">
          <h2>No program yet</h2>
          <p>Pick a ready-made template and change anything you like. Your first workout is a tap away.</p>
          <button className="primary" onClick={onOpenPrograms}>Choose a program</button>
        </div>
        {health && (
          <>
            <DayRing />
            <WeighInCard />
          </>
        )}
      </>
    )
  }

  if (inSession && session) {
    return (
      <SessionView
        program={program}
        session={session}
        setSession={setSession}
        prefs={prefs}
        saving={saving}
        error={error}
        onBack={() => setInSession(false)}
        onFinish={() => void finish()}
      />
    )
  }

  // ---- Today: what's on, and what's next ----
  const shown = session ?? preview
  const durationS = sessionDuration(shown, prefs.fixedRestS, unit)
  const upcoming = upcomingWorkouts(program, shown.workoutIndex, now, 3)
  // On a rest day, say when the next scheduled workout actually is
  const scheduledDay = program.workouts[shown.workoutIndex]?.weekday ?? null
  const nextDate = new Date(now)
  if (scheduledDay !== null) nextDate.setDate(now.getDate() + ((scheduledDay - now.getDay() + 7) % 7))
  const restDayLabel = scheduledDay !== null ? `${longDate(nextDate)} · rest day today` : 'Rest day today. Train now if you like.'
  const minutesIn = session ? Math.max(0, Math.round((now.getTime() - session.startedAt) / 60000)) : 0

  return (
    <>
      <header className="page-head">
        <div className="grow">
          <p className="eyebrow">Program</p>
          <h1 className="program-name">{program.name}</h1>
        </div>
        <button className="icon-btn" onClick={onOpenPrograms} aria-label="Change or edit program">
          <Icon name="edit" />
        </button>
      </header>
      {notice && <p className="notice" role="status">{notice}</p>}

      <section className="card hero">
        <div className="hero-head">
          <div className="grow">
            <h2 className="title-lg">{session ? 'In progress' : restDay ? 'Next workout' : "Today's workout"}</h2>
            <p className="muted">{session ? `Started ${minutesIn} min ago` : restDay ? restDayLabel : longDate(now)}</p>
          </div>
          {!session && program.workouts.length > 1 ? (
            <select
              className="pill-select"
              value={pickedIndex}
              aria-label="Choose workout"
              onChange={(e) => setPickedIndex(Number(e.target.value))}
            >
              {program.workouts.map((w, i) => (
                <option key={w.id} value={i}>{w.name}</option>
              ))}
            </select>
          ) : (
            <span className="pill">{shown.workoutName}</span>
          )}
        </div>

        <ul className="list inset">
          {shown.slots.map((ds) => {
            const ex = findExercise(ds.slot.exerciseId)
            const last = lastWeights[ds.slot.exerciseId]
            const trend = ds.slot.structure.kind === 'timed' || last === undefined ? null : ds.workingWeightG > last ? 'up' : ds.workingWeightG < last ? 'down' : null
            const done = ds.done.filter((d) => d !== null).length
            return (
              <li className="list-row" key={ds.slot.id}>
                <span className="row-title grow">{ex?.name ?? ds.slot.exerciseId}</span>
                <span className="row-value">
                  {trend && <Icon name={trend} className={`trend ${trend}`} />}
                  {session ? `${done}/${ds.planned.length} sets` : planSummary(ds, unit)}
                </span>
              </li>
            )
          })}
        </ul>

        {!session && (
          <p className="muted center meta">
            <Icon name="clock" className="icon-sm" /> {formatDuration(durationS)} · Finish around {shortTime(new Date(now.getTime() + durationS * 1000))}
          </p>
        )}
        <button className="primary big" onClick={start}>{session ? 'Resume workout' : 'Start workout'}</button>
        {session && <button className="link center-self danger-text" onClick={discard}>Discard workout</button>}
      </section>

      {health && (
        <>
          <DayRing />
          <InsightCards />
          <WeighInCard />
          <MeasureCard />
        </>
      )}

      {upcoming.length > 0 && <h2 className="section-title">Upcoming</h2>}
      {upcoming.map((u, i) => {
        const w = program.workouts[u.index]
        if (!w) return null
        const next = buildSession(program, u.index, states, unit)
        return (
          <section className="upcoming" key={`${u.index}-${i}`}>
            <div className="upcoming-head">
              <span className="muted">{u.date ? longDate(u.date) : ['Next up', 'After that', 'Then'][i]}</span>
              <span className="pill small-pill">{w.name}</span>
            </div>
            <ul className="list card-list">
              {next.slots.map((ds) => (
                <li className="list-row" key={ds.slot.id}>
                  <span className="row-title grow">{findExercise(ds.slot.exerciseId)?.name ?? ds.slot.exerciseId}</span>
                  <span className="row-value">{planSummary(ds, unit)}</span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </>
  )
}

// ---- The workout itself: full screen, one tap per set ----

type SessionProps = {
  program: Program
  session: Session
  setSession: (update: (prev: Session | null) => Session | null) => void
  prefs: ReturnType<typeof readPrefs>
  saving: boolean
  error: string | null
  onBack: () => void
  onFinish: () => void
}

function SessionView({ program, session, setSession, prefs, saving, error, onBack, onFinish }: SessionProps) {
  const unit = useUnit()
  const [tab, setTab] = useState<'work' | 'warmup'>('work')
  const [openSlot, setOpenSlot] = useState<string | null>(null)
  const [openDemo, setOpenDemo] = useState<string | null>(null)
  const [showNotes, setShowNotes] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  // Elapsed clock in the bottom bar
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(interval)
  }, [])

  const hasWarmups = prefs.warmup && session.slots.some((ds) => warmupsFor(ds, unit).length > 0)

  function updateSlot(slotIndex: number, change: (s: DraftSlot) => DraftSlot, restEndsAt?: number) {
    setSession((prev) => {
      const current = prev?.slots[slotIndex]
      if (!prev || !current) return prev
      return {
        ...prev,
        slots: prev.slots.map((s, i) => (i === slotIndex ? change(current) : s)),
        restEndsAt: restEndsAt === undefined ? prev.restEndsAt : restEndsAt,
      }
    })
  }

  function changeWeight(slotIndex: number, deltaG: number) {
    updateSlot(slotIndex, (s) => {
      // Never below what the equipment allows (a barbell can't weigh less than the empty bar)
      const floorG = floorOf(s.slot, unit)
      const workingWeightG = Math.max(floorG, s.workingWeightG + deltaG)
      return { ...s, workingWeightG, planned: replanKeepingExtras(s.slot.structure, s.planned, workingWeightG, stepFor(s.slot, unit), floorG) }
    })
  }

  function tapSet(slotIndex: number, setIndex: number) {
    const now = Date.now()
    const ds = session.slots[slotIndex]
    const set = ds?.planned[setIndex]
    if (!ds || !set) return
    const value = nextTapValue(ds.done[setIndex] ?? null, set)
    // Store when rest ENDS: iOS pauses JavaScript in the background, the end time survives that
    const restEnd = value === null || !prefs.restTimer ? undefined : now + restAfter(restFor(ds.slot.restS, prefs.fixedRestS), isHit(set, value), prefs.extraAfterMissS) * 1000
    updateSlot(slotIndex, (s) => ({ ...s, done: s.done.map((d, i) => (i === setIndex ? value : d)) }), restEnd)
  }

  function addSet(slotIndex: number) {
    updateSlot(slotIndex, (s) => ({ ...s, planned: addExtraSet(s.planned), done: [...s.done, null] }))
  }

  function setAmrap(slotIndex: number, setIndex: number, raw: string) {
    const parsed = Number.parseInt(raw, 10)
    const value = raw === '' || Number.isNaN(parsed) ? null : Math.min(100, Math.max(0, parsed))
    updateSlot(slotIndex, (s) => ({ ...s, done: s.done.map((d, i) => (i === setIndex ? value : d)) }))
  }

  function toggleWarmup(slotId: string, index: number, count: number) {
    setSession((prev) => {
      if (!prev) return prev
      const current = prev.warmupDone?.[slotId] ?? Array.from({ length: count }, () => false)
      const next = current.map((d, i) => (i === index ? !d : d))
      return { ...prev, warmupDone: { ...prev.warmupDone, [slotId]: next } }
    })
  }

  const elapsed = formatDuration((now - session.startedAt) / 1000)

  return (
    <div className="session">
      {prefs.restTimer && session.restEndsAt !== null && (
        <RestTimer endsAt={session.restEndsAt} onDismiss={() => setSession((prev) => prev && { ...prev, restEndsAt: null })} />
      )}
      <header className="session-head">
        <button className="icon-btn" onClick={onBack} aria-label="Back to today">
          <Icon name="back" />
        </button>
        <div className="session-title">
          <h1 className="title-md">{session.workoutName}</h1>
          <p className="muted">{program.name}</p>
        </div>
        <span className="icon-btn-spacer" />
      </header>

      {hasWarmups && (
        <Segmented
          label="Workout or warm-up"
          value={tab}
          onChange={setTab}
          options={[{ id: 'work', label: 'Workout' }, { id: 'warmup', label: 'Warm-up' }]}
        />
      )}

      {tab === 'warmup' && hasWarmups ? (
        <>
          <p className="muted">Light sets to get the bar path grooved. They're not saved or counted for progression.</p>
          {session.slots.map((ds) => {
            const sets = warmupsFor(ds, unit)
            if (sets.length === 0) return null
            const done = session.warmupDone?.[ds.slot.id] ?? []
            const name = findExercise(ds.slot.exerciseId)?.name ?? ds.slot.exerciseId
            return (
              <section className="exercise" key={ds.slot.id}>
                <div className="exercise-head static">
                  <span className="exercise-name">{name}</span>
                  <span className="exercise-sum">to {formatWeight(ds.workingWeightG, unit)}</span>
                </div>
                <div className="sets">
                  {sets.map((w, i) => (
                    <div className="set-wrap" key={i}>
                      <button
                        className={`set ${done[i] ? 'done' : ''}`}
                        onClick={() => toggleWarmup(ds.slot.id, i, sets.length)}
                        aria-label={`${name} warm-up ${i + 1}: ${formatWeight(w.weightG, unit)} × ${w.reps}`}
                        aria-pressed={done[i] ?? false}
                      >
                        {w.reps}
                      </button>
                      <span className="set-caption">{weightNumber(w.weightG, unit)}</span>
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
        </>
      ) : (
        session.slots.map((ds, slotIndex) => {
          const ex = findExercise(ds.slot.exerciseId)
          const name = ex?.name ?? ds.slot.exerciseId
          const open = openSlot === ds.slot.id
          const timed = ds.slot.structure.kind === 'timed'
          const plates = ex?.equipment === 'barbell' ? platesPerSide(ds.workingWeightG, unit) : null
          const step = stepFor(ds.slot, unit)
          return (
            <section className="exercise" key={ds.slot.id}>
              <button className="exercise-head" onClick={() => setOpenSlot(open ? null : ds.slot.id)} aria-expanded={open}>
                <span className="exercise-name">{name}</span>
                <span className="exercise-sum">
                  {planSummary(ds, unit)}
                  <Chevron open={open} />
                </span>
              </button>

              <div className="sets">
                {ds.planned.map((set, i) => {
                  const value = ds.done[i] ?? null
                  const result = value === null ? '' : isHit(set, value) ? 'done' : 'missed'
                  const targetLabel = timed ? `${set.target}s` : set.minTarget !== set.target ? `${set.minTarget}-${set.target}` : `${set.target}`
                  return (
                    <div className="set-wrap" key={i}>
                      {set.kind === 'amrap' ? (
                        <input
                          className={`set amrap ${result}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={100}
                          placeholder={`${set.target}+`}
                          value={value ?? ''}
                          onChange={(e) => setAmrap(slotIndex, i, e.target.value)}
                          aria-label={`${name} last set reps`}
                        />
                      ) : (
                        <button className={`set ${result}`} onClick={() => tapSet(slotIndex, i)} aria-label={`${name} set ${i + 1}`}>
                          {value ?? <span className="target">{targetLabel}</span>}
                        </button>
                      )}
                      {!timed && <span className="set-caption">{set.weightG === 0 ? 'BW' : weightNumber(set.weightG, unit)}</span>}
                    </div>
                  )
                })}
                {ds.planned.length < 20 && (
                  <div className="set-wrap">
                    <button className="set add-set" onClick={() => addSet(slotIndex)} aria-label={`Add a set of ${name}`}>+</button>
                    <span className="set-caption">extra</span>
                  </div>
                )}
              </div>

              {open && (
                <div className="exercise-tools">
                  {!timed && (
                    <div className="weight-row">
                      <button className="ghost" onClick={() => changeWeight(slotIndex, -step)} aria-label={`Lower ${name} weight`}>−</button>
                      <span className="weight">{formatWeight(ds.workingWeightG, unit)}</span>
                      <button className="ghost" onClick={() => changeWeight(slotIndex, step)} aria-label={`Raise ${name} weight`}>+</button>
                    </div>
                  )}
                  {plates && plates.length > 0 && <p className="muted">Plates per side: {plates.join(' + ')} {unit}</p>}
                  <p className="muted">
                    {describeStructure(ds.slot.structure)} · rest {formatClock(restFor(ds.slot.restS, prefs.fixedRestS))}
                  </p>
                  {ex?.demoId && (
                    <>
                      <button className="link" onClick={() => setOpenDemo(openDemo === ds.slot.id ? null : ds.slot.id)}>
                        {openDemo === ds.slot.id ? 'Hide demo' : 'How to do it'}
                      </button>
                      {openDemo === ds.slot.id && <ExerciseDemo demoId={ex.demoId} name={name} />}
                    </>
                  )}
                </div>
              )}
            </section>
          )
        })
      )}

      {showNotes && (
        <label className="field">
          Notes
          <textarea
            rows={3}
            maxLength={1000}
            autoFocus
            value={session.notes}
            placeholder="How did it feel? Anything to remember next time?"
            onChange={(e) => {
              const notes = e.target.value
              setSession((prev) => prev && { ...prev, notes })
            }}
          />
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="session-bar">
        <button className={`ghost pill-btn ${session.notes ? 'has-dot' : ''}`} onClick={() => setShowNotes((v) => !v)} aria-expanded={showNotes}>
          Note
        </button>
        <span className="elapsed" aria-label="Time since you started">{elapsed}</span>
        <button className="primary pill-btn" onClick={onFinish} disabled={saving}>
          {saving ? 'Saving…' : 'Finish'}
        </button>
      </div>
    </div>
  )
}
