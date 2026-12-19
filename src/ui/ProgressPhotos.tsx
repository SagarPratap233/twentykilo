import { useEffect, useRef, useState } from 'react'
import { deletePhoto, downloadPhoto, loadPhotos, savePhoto, type Photo, type PhotoView } from '../data/photos'
import { localDate } from '../domain/trend'
import { loadBitmap, toJpegBlob } from './imageTools'
import { Segmented } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const label = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export function ProgressPhotos() {
  const { userId } = useApp()
  const [open, setOpen] = useState(false)
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [view, setView] = useState<PhotoView>('front')
  const [pick, setPick] = useState<{ a: string | null; b: string | null }>({ a: null, b: null })
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    loadPhotos(userId).then((p) => { if (!cancelled) setPhotos(p) }).catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [open, userId, version])

  if (!open) {
    return (
      <section className="card">
        <h2>Progress photos</h2>
        <p className="muted">Optional and private. Only you can open them, they're never sent to AI, and they're deleted with your account.</p>
        <button className="ghost" onClick={() => setOpen(true)}>Open my photos</button>
      </section>
    )
  }

  const mine = (photos ?? []).filter((p) => p.view === view)
  const first = mine.find((p) => p.path === pick.a) ?? mine[0] ?? null
  const second = mine.find((p) => p.path === pick.b) ?? (mine.length > 1 ? mine.at(-1)! : null)

  async function store(jpeg: Blob) {
    setBusy(true)
    setError(null)
    try {
      await savePhoto(userId, localDate(), view, jpeg)
      setCamera(false)
      setPick({ a: null, b: null })
      setVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  async function remove(p: Photo) {
    if (!window.confirm(`Delete the ${p.view} photo from ${label(p.date)}?`)) return
    try {
      await deletePhoto(p.path)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Progress photos</h2>
        <button className="link small-link" onClick={() => { setOpen(false); setCamera(false) }}>Close</button>
      </div>
      <Segmented label="View" value={view} options={[{ id: 'front', label: 'Front' }, { id: 'side', label: 'Side' }]} onChange={(v) => { setView(v); setPick({ a: null, b: null }) }} />
      {error && <p className="error">{error}</p>}
      {camera ? (
        <Camera ghost={mine.at(-1) ?? null} busy={busy} onShot={(b) => void store(b)} onCancel={() => setCamera(false)} />
      ) : (
        <>
          {photos && mine.length === 0 && <p className="muted">No {view} photos yet. Same place, same light and same time of day makes them easy to compare.</p>}
          {first && (
            <div className="grid2">
              {[first, second].map((p, i) => p && (
                <div className="compare" key={i}>
                  {mine.length > 1 && (
                    <select aria-label={i === 0 ? 'Earlier photo' : 'Later photo'} value={p.path} onChange={(e) => setPick(i === 0 ? { a: e.target.value, b: second?.path ?? null } : { a: first.path, b: e.target.value })}>
                      {mine.map((m) => <option key={m.path} value={m.path}>{label(m.date)}</option>)}
                    </select>
                  )}
                  <PrivateImage key={`${p.path}-${version}`} path={p.path} alt={`${p.view} photo, ${label(p.date)}`} />
                  {mine.length === 1 && <span className="muted small">{label(p.date)}</span>}
                  <button className="link danger-text small-link" onClick={() => void remove(p)}>Delete</button>
                </div>
              ))}
            </div>
          )}
          <button className="primary" onClick={() => setCamera(true)}>Take a {view} photo</button>
          <label className="link file-button">
            {busy ? 'Saving…' : 'Choose a photo instead'}
            <input type="file" hidden accept="image/*" onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void loadBitmap(file).then(toJpegBlob).then(store).catch(() => setError("That file isn't a photo this phone can open."))
            }} />
          </label>
        </>
      )}
    </section>
  )
}

// Downloaded with your session and shown from memory; there is no link to share or leak
function PrivateImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let made: string | null = null
    let cancelled = false
    downloadPhoto(path)
      .then((b) => { if (!cancelled) { made = URL.createObjectURL(b); setUrl(made) } })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made) }
  }, [path])
  if (failed) return <p className="muted small">Couldn't load this photo.</p>
  return url ? <img src={url} alt={alt} className={className} /> : <p className="muted small">Loading…</p>
}

// Camera with the last photo showing faintly on top, to stand in the same spot
function Camera({ ghost, busy, onShot, onCancel }: { ghost: Photo | null; busy: boolean; onShot: (jpeg: Blob) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const [count, setCount] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    async function start() {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1440 } }, audio: false })
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        stream = s
        const v = video.current
        if (!v) return
        v.srcObject = s
        v.scrollIntoView({ block: 'center' }) // browsers pause a camera preview that is off screen
        await v.play().catch(() => undefined) // interrupted by a flip or close: nothing to show
      } catch {
        if (!cancelled) setError("Can't open the camera. Allow camera access for this site, or choose a photo instead.")
      }
    }
    void start()
    return () => { cancelled = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [facing])

  useEffect(() => {
    if (count === null) return
    const t = setTimeout(() => {
      if (count > 1) return setCount(count - 1)
      setCount(null)
      const v = video.current
      if (v && v.videoWidth > 0) void createImageBitmap(v).then(toJpegBlob).then(onShot).catch(() => setError("Couldn't take the photo. Try again."))
    }, 1000)
    return () => clearTimeout(t)
  }, [count, onShot])

  return (
    <>
      {error ? <p className="error">{error}</p> : (
        <div className="camera">
          <video ref={video} autoPlay playsInline muted />
          {ghost && <PrivateImage path={ghost.path} alt="" className="ghost-photo" />}
          {count !== null && <span className="countdown" role="status">{count}</span>}
        </div>
      )}
      {!error && (
        <div className="row">
          <button className="ghost small" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}>Flip camera</button>
          <button className="primary small grow" disabled={busy || count !== null} onClick={() => setCount(5)}>{busy ? 'Saving…' : 'Take in 5 seconds'}</button>
        </div>
      )}
      <button className="link" onClick={onCancel}>Cancel</button>
    </>
  )
}
