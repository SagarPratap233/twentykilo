import { useEffect, useState } from 'react'

// Exercise images from free-exercise-db: two frames per exercise, alternated to show the movement
const DEMO_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/'
const FRAME_MS = 900

type Props = { demoId: string; name: string }

export function ExerciseDemo({ demoId, name }: Props) {
  const [frame, setFrame] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const interval = setInterval(() => setFrame((f) => (f === 0 ? 1 : 0)), FRAME_MS)
    return () => clearInterval(interval)
  }, [])

  // If the images can't load, hide the demo instead of showing a broken picture
  if (failed) return null

  return (
    <figure className="demo">
      {[0, 1].map((i) => (
        <img
          key={i}
          src={`${DEMO_BASE}${demoId}/${i}.jpg`}
          alt={i === 0 ? `${name} demonstration` : ''}
          hidden={frame !== i}
          onError={() => setFailed(true)}
        />
      ))}
      <figcaption className="muted">Images: free-exercise-db</figcaption>
    </figure>
  )
}
