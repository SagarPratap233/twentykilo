import { useEffect, useRef, useState } from 'react'
import { formatClock, secondsLeft } from '../domain/restTimer'

type Props = { endsAt: number; onDismiss: () => void }

export function RestTimer({ endsAt, onDismiss }: Props) {
  const [left, setLeft] = useState<number | null>(null)
  const buzzedFor = useRef<number | null>(null)

  // Buzz once when rest ends, so you don't have to watch the screen (Android; iOS ignores it)
  useEffect(() => {
    if (left === 0 && buzzedFor.current !== endsAt && Date.now() - endsAt < 5000) {
      buzzedFor.current = endsAt
      navigator.vibrate?.([200, 100, 200])
    }
  }, [left, endsAt])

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
    <div className={`timer ${left === 0 ? 'timer-done' : ''}`} role="timer" aria-live={left === 0 ? 'assertive' : 'off'}>
      <span>{left === 0 ? 'Rest done, next set!' : `Rest ${formatClock(left)}`}</span>
      <button className="ghost" onClick={onDismiss} aria-label="Hide rest timer">✕</button>
    </div>
  )
}
