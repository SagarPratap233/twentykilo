import { useEffect, useLayoutEffect, useState } from 'react'
import { blankProgram, createFromTemplate, TEMPLATES } from '../domain/templates'
import { GOAL_LABELS, WEEKDAYS, type Program } from '../domain/programs'
import { latestWorkingWeights } from '../domain/stats'
import { deleteProgram, loadPrograms, loadSettings, saveProgram, setActiveProgram } from '../data/programs'
import { loadHistory } from '../data/workouts'
import { ProgramEditor } from './ProgramEditor'
import { Chevron, Icon } from './kit'
import { useApp, useUnit } from './appContext'
import { errorMessage } from './errorMessage'

function tags(p: Program): string[] {
  const days =
    p.schedule === 'rotation'
      ? `${p.daysPerWeek}×/week`
      : p.workouts.map((w) => (w.weekday === null ? '?' : WEEKDAYS[w.weekday])).join(' · ')
  return [GOAL_LABELS[p.goal], `${p.workouts.length} workouts`, days]
}

type Props = { userId: string; onFocusChange: (focused: boolean) => void }

export function ProgramsScreen({ userId, onFocusChange }: Props) {
  const [reloadKey, setReloadKey] = useState(0)
  const [programs, setPrograms] = useState<Program[] | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [lastWeights, setLastWeights] = useState<Record<string, number>>({})
  const [editing, setEditing] = useState<Program | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const unit = useUnit()
  const app = useApp()

  useEffect(() => {
    let cancelled = false
    Promise.all([loadPrograms(), loadSettings(), loadHistory(30)])
      .then(([loadedPrograms, settings, history]) => {
        if (cancelled) return
        setPrograms(loadedPrograms)
        setActiveId(settings.activeProgramId)
        setLastWeights(latestWorkingWeights(history))
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // Opening or closing the editor starts at the top, not wherever the list was scrolled
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    onFocusChange(editing !== null) // the editor is full screen: no tab bar over the form
  }, [editing, onFocusChange])

  // Leaving the Programs tab must always bring the tab bar back
  useEffect(() => () => onFocusChange(false), [onFocusChange])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleSave(program: Program) {
    await saveProgram(program) // throws with the problems; the editor shows them
    if (!activeId) await setActiveProgram(userId, program.id) // your first program becomes active
    setEditing(null)
    setReloadKey((k) => k + 1)
  }

  if (editing) {
    return <ProgramEditor initial={editing} lastWeightsG={lastWeights} onSave={handleSave} onCancel={() => setEditing(null)} />
  }
  if (error && !programs) return <><h1>Programs</h1><p className="error">{error}</p></>
  if (!programs) return <><h1>Programs</h1><p className="muted">Loading…</p></>

  const newId = () => crypto.randomUUID()
  const active = programs.find((p) => p.id === activeId) ?? null
  const others = programs.filter((p) => p.id !== activeId)

  const programCard = (p: Program, isActive: boolean) => (
    <section className={isActive ? 'card program-card active' : 'card program-card'} key={p.id}>
      <div className="program-title">
        {isActive && <span className="check" aria-label="Active"><Icon name="check" className="icon-sm" /></span>}
        <h2 className="grow">{p.name}</h2>
      </div>
      <div className="tags">{tags(p).map((t) => <span className="tag" key={t}>{t}</span>)}</div>
      <div className="row">
        {!isActive && (
          <button className="primary small" disabled={busy} onClick={() => void run(() => setActiveProgram(userId, p.id))}>
            Make active
          </button>
        )}
        <button className="ghost small" onClick={() => setEditing(p)}>Edit</button>
        <button
          className="link danger-text small-link push-right"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Delete "${p.name}"? Your workout history stays.`)) void run(() => deleteProgram(p.id))
          }}
        >
          Delete
        </button>
      </div>
    </section>
  )

  return (
    <>
      <header className="page-head">
        <button className="icon-btn" onClick={() => app.open('workout')} aria-label="Back to Today"><Icon name="back" /></button>
        <h1 className="grow">Programs</h1>
        <button className="ghost small pill-btn" onClick={() => setEditing(blankProgram(newId))}>+ New</button>
      </header>
      {error && <p className="error">{error}</p>}

      {active && <h2 className="section-title">Active program</h2>}
      {active && programCard(active, true)}
      {others.length > 0 && <h2 className="section-title">{active ? 'Your other programs' : 'Your programs'}</h2>}
      {others.map((p) => programCard(p, false))}

      <h2 className="section-title">{programs.length === 0 ? 'Start from a template' : 'Templates'}</h2>
      {programs.length === 0 && <p className="muted">Pick one to copy. You can change every exercise, set and weight.</p>}
      {TEMPLATES.map((t) => (
        <button className="card template-card" key={t.id} onClick={() => setEditing(createFromTemplate(t, newId, lastWeights, unit))}>
          <span className="template-text">
            <span className="template-name">{t.name}</span>
            <span className="muted">{t.description}</span>
            <span className="tags">
              <span className="tag">{GOAL_LABELS[t.goal]}</span>
              <span className="tag">{t.schedule === 'weekdays' ? `${t.workouts.length} days/week` : `${t.daysPerWeek}×/week`}</span>
              <span className="tag">{t.workouts.length} workouts</span>
            </span>
          </span>
          <Chevron />
        </button>
      ))}
    </>
  )
}
