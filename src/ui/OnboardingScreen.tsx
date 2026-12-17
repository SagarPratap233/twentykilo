import { useState } from 'react'
import { saveProfile } from '../data/account'
import { EXPERIENCE_LABELS, GOAL_LABELS, type Experience, type Goal, type Profile, type Sex } from '../domain/profile'
import type { HeightUnit, WeightUnit } from '../domain/units'
import { HeightField } from './fields'
import { Segmented } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

type Props = { profile: Profile; onDone: (profile: Profile, next: 'import' | 'fresh') => void }

const STEPS = ['about', 'body', 'experience', 'goal', 'units', 'start'] as const
type Step = (typeof STEPS)[number]

// About a minute: each step can be skipped, everything can be changed later in Settings
export function OnboardingScreen({ profile, onDone }: Props) {
  const app = useApp()
  const [step, setStep] = useState<Step>('about')
  const [draft, setDraft] = useState<Profile>(profile)
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(app.weightUnit)
  const [heightUnit, setHeightUnit] = useState<HeightUnit>(app.heightUnit)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [todayIso] = useState(() => new Date().toISOString().slice(0, 10))
  const index = STEPS.indexOf(step)

  const next = () => setStep(STEPS[Math.min(index + 1, STEPS.length - 1)] ?? 'start')
  const back = () => setStep(STEPS[Math.max(index - 1, 0)] ?? 'about')

  async function finish(start: 'import' | 'fresh') {
    setBusy(true)
    setError(null)
    try {
      const done: Profile = { ...draft, onboardedAt: new Date().toISOString() }
      await app.setUnits({ weightUnit, heightUnit })
      await saveProfile(app.userId, done)
      onDone(done, start)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <>
      <p className="eyebrow">Step {index + 1} of {STEPS.length}</p>
      <div className="progress-dots" aria-hidden="true">
        {STEPS.map((s, i) => <span key={s} className={i <= index ? 'on' : ''} />)}
      </div>

      {step === 'about' && (
        <>
          <h1>About you</h1>
          <p className="muted">Used for calorie and protein targets. Calorie formulas differ by sex.</p>
          <Choice<Sex> value={draft.sex} options={[{ id: 'male', label: 'Male' }, { id: 'female', label: 'Female' }]} onPick={(sex) => setDraft({ ...draft, sex })} />
          <label className="field">
            Date of birth
            <input type="date" value={draft.dateOfBirth ?? ''} max={todayIso} onChange={(e) => setDraft({ ...draft, dateOfBirth: e.target.value || null })} />
          </label>
        </>
      )}

      {step === 'body' && (
        <>
          <h1>Your height</h1>
          <Segmented label="Height unit" value={heightUnit} options={[{ id: 'cm', label: 'cm' }, { id: 'ftin', label: 'ft / in' }]} onChange={setHeightUnit} />
          <HeightField key={heightUnit} mm={draft.heightMm} unit={heightUnit} onChange={(heightMm) => setDraft({ ...draft, heightMm })} />
        </>
      )}

      {step === 'experience' && (
        <>
          <h1>Training experience</h1>
          <p className="muted">How long have you been lifting regularly?</p>
          <Choice<Experience>
            value={draft.experience}
            options={(Object.keys(EXPERIENCE_LABELS) as Experience[]).map((id) => ({ id, label: EXPERIENCE_LABELS[id] }))}
            onPick={(experience) => setDraft({ ...draft, experience })}
          />
        </>
      )}

      {step === 'goal' && (
        <>
          <h1>Your goal</h1>
          <Choice<Goal>
            value={draft.goal}
            options={(Object.keys(GOAL_LABELS) as Goal[]).map((id) => ({ id, label: GOAL_LABELS[id] }))}
            onPick={(goal) => setDraft({ ...draft, goal })}
          />
        </>
      )}

      {step === 'units' && (
        <>
          <h1>Weight unit</h1>
          <p className="muted">For the bar, your body weight and food. You can switch any time.</p>
          <Segmented label="Weight unit" value={weightUnit} options={[{ id: 'kg', label: 'Kilograms' }, { id: 'lb', label: 'Pounds' }]} onChange={setWeightUnit} />
        </>
      )}

      {step === 'start' && (
        <>
          <h1>How do you want to start?</h1>
          <button className="card choice-card" disabled={busy} onClick={() => void finish('import')}>
            <span className="row-title">Import my history</span>
            <span className="row-hint">From StrongLifts, Strong, Hevy or a spreadsheet. Your weights carry over.</span>
          </button>
          <button className="card choice-card" disabled={busy} onClick={() => void finish('fresh')}>
            <span className="row-title">Start fresh</span>
            <span className="row-hint">Pick a program and log your first workout.</span>
          </button>
          <p className="muted small-note">Body-composition report upload arrives in a later update.</p>
        </>
      )}

      {error && <p className="error">{error}</p>}
      {step !== 'start' && (
        <div className="row between onboarding-nav">
          {index > 0 ? <button className="link" onClick={back}>Back</button> : <span />}
          <span className="row">
            <button className="link muted-link" onClick={next}>Skip</button>
            <button className="primary pill-btn" onClick={next}>Next</button>
          </span>
        </div>
      )}
      {step === 'start' && <button className="link" onClick={back}>Back</button>}
    </>
  )
}

function Choice<T extends string>({ value, options, onPick }: { value: T | null; options: { id: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <div className="choice-list" role="radiogroup">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? 'choice active' : 'choice'} onClick={() => onPick(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
