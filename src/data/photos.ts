// Progress photos. Read with the signed-in session and shown from memory: no link to a photo ever exists,
// so nothing keeps working after sign-out and nothing can be forwarded. Never sent to any AI.
import { supabase } from './supabase'

export type PhotoView = 'front' | 'side'
export type Photo = { path: string; date: string; view: PhotoView }
const BUCKET = 'progress-photos'

export async function loadPhotos(userId: string): Promise<Photo[]> {
  const out: Photo[] = []
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from(BUCKET).list(userId, { limit: 100, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw error
    for (const f of data) {
      const m = /^(\d{4}-\d{2}-\d{2})-(front|side)\.jpg$/.exec(f.name)
      if (m) out.push({ path: `${userId}/${f.name}`, date: m[1]!, view: m[2] as PhotoView })
    }
    if (data.length < 100) return out
  }
}

// One photo per view per day; taking it again replaces it
export async function savePhoto(userId: string, date: string, view: PhotoView, jpeg: Blob): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).upload(`${userId}/${date}-${view}.jpg`, jpeg, { contentType: 'image/jpeg', upsert: true, cacheControl: '0' })
  if (error) throw error
}

export async function downloadPhoto(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path)
  if (error) throw error
  return data
}

export async function deletePhoto(path: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).remove([path])
  if (error) throw error
}

// Files don't go with the account by themselves, so this runs first
export async function deleteAllPhotos(userId: string): Promise<void> {
  for (;;) {
    const { data, error } = await supabase.storage.from(BUCKET).list(userId, { limit: 100 })
    if (error) throw error
    if (data.length === 0) return
    const { data: removed, error: removeError } = await supabase.storage.from(BUCKET).remove(data.map((f) => `${userId}/${f.name}`))
    if (removeError) throw removeError
    if (removed.length === 0) throw new Error("Couldn't delete your progress photos.")
  }
}
