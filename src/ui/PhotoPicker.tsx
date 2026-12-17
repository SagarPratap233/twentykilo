import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { loadBitmap, toJpegBase64, type Rect } from './imageTools'

type Props = {
  label: string // e.g. "Photo of your meal"
  hint?: string
  allowCover?: boolean // documents: let the user black out names and ID numbers before sending
  busy?: boolean
  onSend: (jpegBase64: string) => void
  onCancel: () => void
}

// Take or pick a photo, optionally cover parts of it, then send a resized JPEG. Nothing leaves the phone until "Send".
export function PhotoPicker({ label, hint, allowCover = false, busy = false, onSend, onCancel }: Props) {
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [covers, setCovers] = useState<Rect[]>([])
  const [drawing, setDrawing] = useState<Rect | null>(null)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  async function pick(file: File | undefined) {
    if (!file) return
    setError(null)
    try {
      const bmp = await loadBitmap(file)
      setBitmap(bmp)
      setCovers([])
      setPreviewUrl(URL.createObjectURL(file))
    } catch {
      setError("That file isn't a photo this phone can open.")
    }
  }

  // Pointer position in image pixels
  function toImage(e: PointerEvent): { x: number; y: number } | null {
    const box = boxRef.current?.getBoundingClientRect()
    if (!box || !bitmap) return null
    return {
      x: Math.min(Math.max(0, ((e.clientX - box.left) / box.width) * bitmap.width), bitmap.width),
      y: Math.min(Math.max(0, ((e.clientY - box.top) / box.height) * bitmap.height), bitmap.height),
    }
  }
  const rectFrom = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y),
  })

  function send() {
    if (!bitmap) return
    try {
      onSend(toJpegBase64(bitmap, covers))
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <section className="card">
      <h2>{label}</h2>
      {hint && <p className="muted">{hint}</p>}
      {!bitmap && (
        <div className="grid2">
          <label className="ghost file-button">
            Take photo
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target.files?.[0])} />
          </label>
          <label className="ghost file-button">
            Choose photo
            <input type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
          </label>
        </div>
      )}
      {bitmap && previewUrl && (
        <>
          {allowCover && <p className="muted small">Drag over names, phone numbers or ID numbers to cover them. Tap a box to remove it.</p>}
          <div
            ref={boxRef}
            className={allowCover ? 'photo-box drawable' : 'photo-box'}
            style={{ aspectRatio: `${bitmap.width} / ${bitmap.height}` }}
            onPointerDown={(e) => {
              if (!allowCover) return
              const p = toImage(e)
              if (!p) return
              ;(e.target as Element).setPointerCapture?.(e.pointerId)
              start.current = p
              setDrawing({ x: p.x, y: p.y, w: 0, h: 0 })
            }}
            onPointerMove={(e) => {
              const p = start.current ? toImage(e) : null
              if (p && start.current) setDrawing(rectFrom(start.current, p))
            }}
            onPointerUp={() => {
              if (drawing && drawing.w > 8 && drawing.h > 8) setCovers([...covers, drawing])
              start.current = null
              setDrawing(null)
            }}
          >
            <img src={previewUrl} alt="" draggable={false} />
            {[...covers, ...(drawing ? [drawing] : [])].map((r, i) => (
              <button
                key={i}
                className="cover"
                aria-label="Remove this cover"
                style={{
                  left: `${(r.x / bitmap.width) * 100}%`, top: `${(r.y / bitmap.height) * 100}%`,
                  width: `${(r.w / bitmap.width) * 100}%`, height: `${(r.h / bitmap.height) * 100}%`,
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setCovers(covers.filter((_, j) => j !== i))}
              />
            ))}
          </div>
          <div className="row">
            <button className="ghost small" onClick={() => { setBitmap(null); setPreviewUrl(null) }}>Retake</button>
            <button className="primary small grow" disabled={busy} onClick={send}>{busy ? 'Reading…' : 'Send'}</button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <button className="link" onClick={onCancel}>Cancel</button>
    </section>
  )
}
