import { useState } from 'react'
import { defaultStartWeightG, findExercise, MUSCLE_LABELS, MUSCLES, searchExercises, type Muscle } from '../domain/catalog'
import {
  GOAL_LABELS, newSlot, programForUnit, slotForUnit, suggestSlot, validateProgram, weeklySetsPerMuscle, WEEKDAYS,
  type Goal, type Program, type ProgramWorkout, type Slot,
} from '../domain/programs'
import {
  defaultMethod, defaultStructure, describeStructure, METHOD_LABELS, STRUCTURE_LABELS,
  type ProgressionMethod, type SetStructure, type StructureKind,
} from '../domain/sets'
import { formatWeight } from '../domain/units'
import { NumberField, WeightField } from './fields'
import { useUnit } from './appContext'
import { Icon, ToggleRow } from './kit'
import { errorMessage } from './errorMessage'

const MIN_WEEKLY_SETS = 10

type Props = {
  initial: Program
  lastWeightsG: Record<string, number>
  onSave: (p: Program) => Promise<void>
  onCancel: () => void
}

export function ProgramEditor({ initial, lastWeightsG, onSave, onCancel }: Props) {
  const unit = useUnit()
  // Shown and saved in loadable weights for the user's unit (a kg program in lb shows 45 lb, not 44)
  const [baseline] = useState(() => programForUnit(initial, unit))
  const [program, setProgram] = useState<Program>(baseline)
  const [openSlot, setOpenSlot] = useState<string | null>(null)
  const [pickerFor, setPickerFor] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  const update = (change: Partial<Program>) => setProgram((p) => ({ ...p, ...change }))
  const updateWorkout = (workoutId: string, change: (w: ProgramWorkout) => ProgramWorkout) =>
    setProgram((p) => ({ ...p, workouts: p.workouts.map((w) => (w.id === workoutId ? change(w) : w)) }))
  const updateSlot = (workoutId: string, slotId: string, change: (s: Slot) => Slot) =>
    updateWorkout(workoutId, (w) => ({ ...w, slots: w.slots.map((s) => (s.id === slotId ? change(s) : s)) }))

  const dirty = JSON.stringify(program) !== JSON.stringify(baseline)

  function cancel() {
    if (dirty && !window.confirm('Discard your changes to this program?')) return
    onCancel()
  }

  function addWorkout() {
    if (program.workouts.length >= 7) return
    // First free letter, so removing B from A/B/C and adding again gives B, not a second C
    const taken = new Set(program.workouts.map((w) => w.name.trim()))
    const name = 'ABCDEFG'.split('').find((l) => !taken.has(l)) ?? `Workout ${program.workouts.length + 1}`
    update({ workouts: [...program.workouts, { id: crypto.randomUUID(), name, weekday: null, slots: [] }] })
  }

  function removeWorkout(workoutId: string) {
    if (program.workouts.length <= 1 || !window.confirm('Remove this workout?')) return
    update({ workouts: program.workouts.filter((w) => w.id !== workoutId) })
  }

  function addExercise(workoutId: string, exerciseId: string) {
    const ex = findExercise(exerciseId)
    if (!ex) return
    const slot = slotForUnit(newSlot(ex, program.goal, crypto.randomUUID(), lastWeightsG[ex.id] ?? defaultStartWeightG(ex, unit)), unit)
    updateWorkout(workoutId, (w) => ({ ...w, slots: [...w.slots, slot] }))
    setPickerFor(null)
    setOpenSlot(slot.id)
  }

  function moveSlot(workoutId: string, index: number, delta: number) {
    updateWorkout(workoutId, (w) => {
      const target = index + delta
      if (target < 0 || target >= w.slots.length) return w
      const slots = [...w.slots]
      const [moved] = slots.splice(index, 1)
      if (!moved) return w
      slots.splice(target, 0, moved)
      return { ...w, slots }
    })
  }

  async function save() {
    const problems = validateProgram(program, unit)
    setErrors(problems)
    if (problems.length > 0) return
    setSaving(true)
    try {
      await onSave({ ...program, name: program.name.trim() })
    } catch (err) {
      setErrors([errorMessage(err)])
    } finally {
      setSaving(false)
    }
  }

  const volume = weeklySetsPerMuscle(program)

  return (
    <>
      <header className="sticky-head">
        <button className="icon-btn" onClick={cancel} aria-label="Back without saving">
          <Icon name="back" />
        </button>
        <h1 className="title-md grow truncate-line">{program.name.trim() || 'Edit program'}</h1>
        <button className="primary small pill-btn" disabled={saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </header>
      <label className="field">
        Program name
        <input value={program.name} maxLength={60} onChange={(e) => update({ name: e.target.value })} />
      </label>
      <label className="field">
        Goal
        <select value={program.goal} onChange={(e) => update({ goal: e.target.value as Goal })}>
          {(Object.keys(GOAL_LABELS) as Goal[]).map((g) => (
            <option key={g} value={g}>{GOAL_LABELS[g]}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Schedule
        <select value={program.schedule} onChange={(e) => update({ schedule: e.target.value as Program['schedule'] })}>
          <option value="rotation">Rotation: workouts in order (A → B → …)</option>
          <option value="weekdays">Fixed weekdays</option>
        </select>
      </label>
      {program.schedule === 'rotation' && (
        <NumberField label="Training days per week" value={program.daysPerWeek} min={1} max={7} onChange={(v) => update({ daysPerWeek: v })} />
      )}

      <h2 className="section-title">Workouts</h2>
      {program.workouts.map((w) => (
        <section className="card" key={w.id}>
          <div className="row">
            <input
              className="grow"
              value={w.name}
              maxLength={60}
              aria-label="Workout name"
              onChange={(e) => {
                const name = e.target.value
                updateWorkout(w.id, (x) => ({ ...x, name }))
              }}
            />
            {program.schedule === 'weekdays' && (
              <select
                className="narrow"
                value={w.weekday ?? ''}
                aria-label="Day"
                onChange={(e) => {
                  const v = e.target.value
                  updateWorkout(w.id, (x) => ({ ...x, weekday: v === '' ? null : Number(v) }))
                }}
              >
                <option value="">Day</option>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>{d}</option>
                ))}
              </select>
            )}
            <button className="ghost small" onClick={() => removeWorkout(w.id)} aria-label="Remove workout">✕</button>
          </div>

          {w.slots.map((s, i) => {
            const ex = findExercise(s.exerciseId)
            const open = openSlot === s.id
            return (
              <div className="slot" key={s.id}>
                <div className="row">
                  <button className="slot-title grow" onClick={() => setOpenSlot(open ? null : s.id)}>
                    <strong>{ex?.name ?? s.exerciseId}</strong>
                    <span className="muted">
                      {describeStructure(s.structure)}
                      {s.structure.kind !== 'timed' && ` · start ${formatWeight(s.startWeightG, unit)}`}
                    </span>
                  </button>
                  <button className="ghost small" onClick={() => moveSlot(w.id, i, -1)} aria-label="Move up">↑</button>
                  <button className="ghost small" onClick={() => moveSlot(w.id, i, 1)} aria-label="Move down">↓</button>
                  <button
                    className="ghost small"
                    onClick={() => updateWorkout(w.id, (x) => ({ ...x, slots: x.slots.filter((y) => y.id !== s.id) }))}
                    aria-label="Remove exercise"
                  >
                    ✕
                  </button>
                </div>
                {open && <SlotEditor slot={s} goal={program.goal} onChange={(change) => updateSlot(w.id, s.id, change)} />}
              </div>
            )
          })}

          {pickerFor === w.id ? (
            <ExercisePicker onPick={(id) => addExercise(w.id, id)} onClose={() => setPickerFor(null)} />
          ) : (
            <button className="ghost" onClick={() => setPickerFor(w.id)}>+ Add exercise</button>
          )}
        </section>
      ))}
      {program.workouts.length < 7 && <button className="ghost" onClick={addWorkout}>+ Add workout</button>}

      <section className="card">
        <h2>Weekly sets per muscle</h2>
        <p className="muted">About {MIN_WEEKLY_SETS}+ sets a week for each muscle you want to grow.</p>
        {MUSCLES.map((m) => {
          const sets = Math.round(volume[m] * 10) / 10
          const tone = sets === 0 ? 'error' : sets < MIN_WEEKLY_SETS ? 'warn' : 'ok'
          return (
            <p className="history-line" key={m}>
              <span>{MUSCLE_LABELS[m]}</span>
              <span className={tone}>{sets}</span>
            </p>
          )
        })}
      </section>

      {errors.length > 0 && (
        <div className="error-box">
          {errors.map((e, i) => (
            <p className="error" key={i}>{e}</p>
          ))}
        </div>
      )}
      <button className="primary" disabled={saving} onClick={() => void save()}>
        {saving ? 'Saving…' : 'Save program'}
      </button>
    </>
  )
}

type SlotEditorProps = { slot: Slot; goal: Goal; onChange: (change: (s: Slot) => Slot) => void }

function SlotEditor({ slot, goal, onChange }: SlotEditorProps) {
  const unit = useUnit()
  const ex = findExercise(slot.exerciseId)
  return (
    <div className="slot-editor">
      {ex && (
        <button className="link" onClick={() => onChange((x) => slotForUnit({ ...x, ...suggestSlot(ex, goal) }, unit))}>
          Use suggested sets for this goal
        </button>
      )}
      <label className="field">
        How the sets work
        <select
          value={slot.structure.kind}
          onChange={(e) => {
            const kind = e.target.value as StructureKind
            onChange((x) => ({ ...x, structure: defaultStructure(kind), progression: { ...x.progression, method: defaultMethod(kind) } }))
          }}
        >
          {(Object.keys(STRUCTURE_LABELS) as StructureKind[]).map((k) => (
            <option key={k} value={k}>{STRUCTURE_LABELS[k]}</option>
          ))}
        </select>
      </label>
      <StructureFields structure={slot.structure} onChange={(structure) => onChange((x) => ({ ...x, structure }))} />
      <label className="field">
        Progression
        <select
          value={slot.progression.method}
          onChange={(e) => {
            const method = e.target.value as ProgressionMethod
            onChange((x) => ({ ...x, progression: { ...x.progression, method } }))
          }}
        >
          {(Object.keys(METHOD_LABELS) as ProgressionMethod[]).map((m) => (
            <option key={m} value={m}>{METHOD_LABELS[m]}</option>
          ))}
        </select>
      </label>
      <div className="grid2">
        <WeightField label={`Add each time (${unit})`} grams={slot.progression.incrementG} unit={unit} maxG={20_000} onChange={(incrementG) => onChange((x) => ({ ...x, progression: { ...x.progression, incrementG } }))} />
        <WeightField label={`Starting weight (${unit})`} grams={slot.startWeightG} unit={unit} onChange={(startWeightG) => onChange((x) => ({ ...x, startWeightG }))} />
      </div>
      <NumberField label="Rest between sets (seconds)" value={slot.restS} min={0} max={600} step={15} onChange={(restS) => onChange((x) => ({ ...x, restS }))} />
      <ToggleRow
        label="Show warm-up sets"
        hint="Barbell lifts only: lighter sets before the first work set"
        checked={slot.warmup}
        onChange={(warmup) => onChange((x) => ({ ...x, warmup }))}
      />
      <p className="muted">The starting weight is used until you log this exercise in this program; after that, progression takes over.</p>
    </div>
  )
}

function StructureFields({ structure: s, onChange }: { structure: SetStructure; onChange: (s: SetStructure) => void }) {
  switch (s.kind) {
    case 'straight':
    case 'amrap':
      return (
        <div className="grid2">
          <NumberField label="Sets" value={s.sets} min={1} max={10} onChange={(sets) => onChange({ ...s, sets })} />
          <NumberField label="Reps" value={s.reps} min={1} max={50} onChange={(reps) => onChange({ ...s, reps })} />
        </div>
      )
    case 'ascending':
    case 'reverse':
      return (
        <div className="grid2">
          <NumberField label="Sets" value={s.sets} min={2} max={8} onChange={(sets) => onChange({ ...s, sets })} />
          <NumberField label="Reps on heaviest set" value={s.topReps} min={1} max={30} onChange={(topReps) => onChange({ ...s, topReps })} />
          <NumberField label="Extra reps per lighter set" value={s.repStep} min={0} max={10} onChange={(repStep) => onChange({ ...s, repStep })} />
          <NumberField label="Weight change per set (%)" value={s.stepPercent} min={1} max={30} onChange={(stepPercent) => onChange({ ...s, stepPercent })} />
        </div>
      )
    case 'topBackoff':
      return (
        <div className="grid2">
          <NumberField label="Top set reps" value={s.topReps} min={1} max={30} onChange={(topReps) => onChange({ ...s, topReps })} />
          <NumberField label="Back-off sets" value={s.backoffSets} min={1} max={8} onChange={(backoffSets) => onChange({ ...s, backoffSets })} />
          <NumberField label="Back-off reps" value={s.backoffReps} min={1} max={30} onChange={(backoffReps) => onChange({ ...s, backoffReps })} />
          <NumberField label="Back-off weight (% of top)" value={s.backoffPercent} min={50} max={99} onChange={(backoffPercent) => onChange({ ...s, backoffPercent })} />
        </div>
      )
    case 'repRange':
      return (
        <div className="grid2">
          <NumberField label="Sets" value={s.sets} min={1} max={10} onChange={(sets) => onChange({ ...s, sets })} />
          <NumberField label="Min reps" value={s.minReps} min={1} max={50} onChange={(minReps) => onChange({ ...s, minReps })} />
          <NumberField label="Max reps" value={s.maxReps} min={1} max={50} onChange={(maxReps) => onChange({ ...s, maxReps })} />
        </div>
      )
    case 'timed':
      return (
        <div className="grid2">
          <NumberField label="Sets" value={s.sets} min={1} max={10} onChange={(sets) => onChange({ ...s, sets })} />
          <NumberField label="Seconds" value={s.seconds} min={5} max={600} step={5} onChange={(seconds) => onChange({ ...s, seconds })} />
        </div>
      )
  }
}

function ExercisePicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [muscle, setMuscle] = useState<Muscle | 'all'>('all')
  const results = searchExercises(query, muscle)
  return (
    <div className="picker">
      <div className="row">
        <input className="grow" type="search" placeholder="Search exercises" aria-label="Search exercises" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="ghost small" onClick={onClose}>Done</button>
      </div>
      <select value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle | 'all')} aria-label="Muscle">
        <option value="all">All muscles</option>
        {MUSCLES.map((m) => (
          <option key={m} value={m}>{MUSCLE_LABELS[m]}</option>
        ))}
      </select>
      <div className="picker-list">
        {results.map((ex) => (
          <button key={ex.id} className="picker-item" onClick={() => onPick(ex.id)}>
            <span>{ex.name}</span>
            <span className="muted">{ex.muscles.map((m) => MUSCLE_LABELS[m]).join(', ')}</span>
          </button>
        ))}
        {results.length === 0 && <p className="muted">No match.</p>}
      </div>
    </div>
  )
}
