import { useState } from 'react'
import { formatWeight, gramsFromInput, mmFromHeight, parseDecimal, weightNumber, type HeightUnit, type WeightUnit } from '../domain/units'

// Keeps what the user is typing (including an empty box or "2.") and only reports valid numbers.
// Without this, clearing a field snaps the old value straight back in.
function useNumberText(value: number, toText: (v: number) => string, fromText: (t: string) => number | null) {
  const [text, setText] = useState(() => toText(value))
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) {
    setLastValue(value)
    // Changed from outside (e.g. "Use suggested sets"): show it. Our own typing ("2." → 2) is left alone.
    if (fromText(text) !== value) setText(toText(value))
  }
  return [text, setText] as const
}

type NumberFieldProps = { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }

// Whole numbers: reps, sets, seconds. Numeric keypad.
export function NumberField({ label, value, min, max, step = 1, onChange }: NumberFieldProps) {
  const [text, setText] = useNumberText(value, String, (t) => (t.trim() === '' ? null : Number(t)))
  const parsed = Number(text)
  const invalid = text.trim() === '' || !Number.isInteger(parsed) || parsed < min || parsed > max
  return (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="numeric"
        value={text}
        min={min}
        max={max}
        step={step}
        aria-invalid={invalid}
        onChange={(e) => {
          setText(e.target.value)
          const v = Number(e.target.value)
          if (e.target.value.trim() !== '' && Number.isInteger(v)) onChange(v)
        }}
        onBlur={() => {
          if (invalid) setText(String(value)) // leaving a blank/bad box puts the real value back
        }}
      />
      {invalid && <span className="error">Enter {min}–{max}</span>}
    </label>
  )
}

type WeightFieldProps = { label: string; grams: number; unit: WeightUnit; maxG?: number; onChange: (grams: number) => void }

// Weights and increments, in the user's unit. Decimal keypad; accepts "2.5" and "2,5".
export function WeightField({ label, grams, unit, maxG = 500_000, onChange }: WeightFieldProps) {
  const [text, setText] = useNumberText(grams, (g) => weightNumber(g, unit), (t) => gramsFromInput(t, unit))
  const value = gramsFromInput(text, unit)
  const invalid = value === null || value > maxG
  return (
    <label className="field">
      {label}
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-invalid={invalid}
        onChange={(e) => {
          setText(e.target.value)
          const g = gramsFromInput(e.target.value, unit)
          if (g !== null && g <= maxG) onChange(g)
        }}
        onBlur={() => setText(weightNumber(grams, unit))}
      />
      {invalid && (
        <span className="error">{value === null ? 'Enter a number like 2.5' : `At most ${formatWeight(maxG, unit)}`}</span>
      )}
    </label>
  )
}

type DecimalFieldProps = { label: string; value: number | null; suffix?: string; min?: number; max?: number; onChange: (v: number | null) => void }

// Any decimal measurement (cm, %, kcal). Empty is allowed and means "not set".
export function DecimalField({ label, value, suffix, min = 0, max = Number.MAX_SAFE_INTEGER, onChange }: DecimalFieldProps) {
  const [text, setText] = useState(value === null ? '' : String(value))
  const parsed = text.trim() === '' ? null : parseDecimal(text)
  const invalid = text.trim() !== '' && (parsed === null || parsed < min || parsed > max)
  return (
    <label className="field">
      {label}
      <span className="input-suffix">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-invalid={invalid}
          onChange={(e) => {
            setText(e.target.value)
            const v = e.target.value.trim() === '' ? null : parseDecimal(e.target.value)
            if (e.target.value.trim() === '') onChange(null)
            else if (v !== null && v >= min && v <= max) onChange(v)
          }}
        />
        {suffix && <span className="suffix">{suffix}</span>}
      </span>
      {invalid && <span className="error">Enter a number{max < Number.MAX_SAFE_INTEGER ? ` from ${min} to ${max}` : ''}</span>}
    </label>
  )
}

type HeightFieldProps = { mm: number | null; unit: HeightUnit; onChange: (mm: number | null) => void }

// Height in cm, or feet + inches. Reports whole millimetres; null while empty or out of range.
export function HeightField({ mm, unit, onChange }: HeightFieldProps) {
  const totalIn = mm === null ? null : mm / 25.4
  const [cm, setCm] = useState(mm === null ? '' : String(Math.round(mm / 10)))
  const [ft, setFt] = useState(totalIn === null ? '' : String(Math.floor(Math.round(totalIn) / 12)))
  const [inch, setInch] = useState(totalIn === null ? '' : String(Math.round(totalIn) % 12))
  const ok = (v: number) => v >= 1000 && v <= 2500
  function report(next: number | null) {
    onChange(next !== null && ok(next) ? next : null)
  }
  if (unit === 'cm') {
    const v = parseDecimal(cm)
    const invalid = cm.trim() !== '' && (v === null || !ok(mmFromHeight('cm', v)))
    return (
      <label className="field">
        Height
        <span className="input-suffix">
          <input type="text" inputMode="decimal" autoComplete="off" value={cm} aria-invalid={invalid}
            onChange={(e) => { setCm(e.target.value); const n = parseDecimal(e.target.value); report(n === null ? null : mmFromHeight('cm', n)) }} />
          <span className="suffix">cm</span>
        </span>
        {invalid && <span className="error">Enter 100–250 cm</span>}
      </label>
    )
  }
  const f = Number(ft)
  const i = inch.trim() === '' ? 0 : Number(inch)
  const invalid = ft.trim() !== '' && (!Number.isInteger(f) || !Number.isFinite(i) || i < 0 || i >= 12 || !ok(mmFromHeight('ftin', f, i)))
  return (
    <div className="field">
      Height
      <div className="grid2">
        <span className="input-suffix">
          <input type="text" inputMode="numeric" aria-label="Feet" value={ft} aria-invalid={invalid}
            onChange={(e) => { setFt(e.target.value); report(mmFromHeight('ftin', Number(e.target.value), i)) }} />
          <span className="suffix">ft</span>
        </span>
        <span className="input-suffix">
          <input type="text" inputMode="numeric" aria-label="Inches" value={inch} aria-invalid={invalid}
            onChange={(e) => { setInch(e.target.value); report(mmFromHeight('ftin', f, Number(e.target.value || 0))) }} />
          <span className="suffix">in</span>
        </span>
      </div>
      {invalid && <span className="error">Enter a height from 3′ 4″ to 8′ 2″</span>}
    </div>
  )
}
