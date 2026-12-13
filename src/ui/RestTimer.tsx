import { useEffect, useState } from 'react'
import { formatClock, secondsLeft } from '../domain/restTimer'

type Props = { endsAt: number; onDismiss: () => void }

export function RestTimer({ endsAt, onDismiss }: Props) {
  const [left, setLeft] = useState<number | null>(null)

  useEffect(() => {
    // Recompute from the end time on every tick instead of counting down
    const tick = () => setLeft(secondsLeft(endsAt, Date.now()))
    const first = setTimeout(tick, 0)
    const interval = setInterval(tick, 250)
    return () => {
      clearTimeout(first)
      clearInterval(interval)
    }
  }, [endsAt])

  if (left === null) return null
  return (
    <div className={`timer ${left === 0 ? 'timer-done' : ''}`} role="timer">
      <span>{left === 0 ? 'Rest done, next set!' : `Rest ${formatClock(left)}`}</span>
      <button className="ghost" onClick={onDismiss} aria-label="Hide rest timer">✕</button>
    </div>
  )
}
