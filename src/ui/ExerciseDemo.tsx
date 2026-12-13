
import { useEffect, useState } from 'react'

type Props = {
  demoId: string
  name: string
}

const DEMO_BASE =
  'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/'

const FRAME_MS = 900

export function ExerciseDemo({ demoId, name }: Props) {
  const [frame, setFrame] = useState(0)

  useEffect(() => {
    const interval = window.setInterval(() => {
      setFrame((current) => (current === 0 ? 1 : 0))
    }, FRAME_MS)

    return () => window.clearInterval(interval)
  }, [demoId])

  const imageUrl = `${DEMO_BASE}${demoId}/${frame}.jpg`

  return (
    <div className="exercise-demo">
      <img src={imageUrl} alt={`${name} demonstration`} />
    </div>
  )
}
