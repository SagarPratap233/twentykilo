// Photos are shrunk on the phone before upload: at most 1568 px on the long edge (what Claude reads at full detail),
// JPEG at 80%. A 12 MP photo goes from ~4 MB to ~300 KB.
import { fitWithin } from '../domain/imageSize'

export const MAX_EDGE = 1568

export async function loadBitmap(file: Blob): Promise<ImageBitmap> {
  // from-image respects the phone's EXIF rotation, so portrait photos aren't sideways
  return createImageBitmap(file, { imageOrientation: 'from-image' })
}

// Draws the image (plus any black cover boxes, in image pixels) scaled to fit, and returns base64 JPEG
export function toJpegBase64(img: CanvasImageSource & { width: number; height: number }, covers: Rect[] = []): string {
  const { width, height } = fitWithin(img.width, img.height, MAX_EDGE)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error("This phone can't prepare photos. Enter it by hand.")
  ctx.drawImage(img, 0, 0, width, height)
  ctx.fillStyle = '#000'
  const sx = width / img.width
  const sy = height / img.height
  for (const r of covers) ctx.fillRect(r.x * sx, r.y * sy, r.w * sx, r.h * sy)
  const url = canvas.toDataURL('image/jpeg', 0.8)
  return url.slice(url.indexOf(',') + 1)
}

export type Rect = { x: number; y: number; w: number; h: number }

export async function fileToBase64(file: Blob): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(binary)
}

// For storing a photo: same shrinking, and redrawing it also drops location and camera details
export async function toJpegBlob(img: ImageBitmap): Promise<Blob> {
  const base64 = toJpegBase64(img)
  return new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })
}
