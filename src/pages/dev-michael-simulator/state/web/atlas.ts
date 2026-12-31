import type { Pixels } from '@/lib/photoMatching/skylineFit'
import { RecentCache } from '@/lib/recentCache'
import { fromBase64 } from '@/lib/bytes'
import type { FrameRead } from '../frames'
import { stillsReaderAtom, type Stills } from '../atlas'
import { frameBindings, readVideoFrame } from './matching'
import { readTripCameras } from '../../matching/camera'
import { frameTimes } from '../../core/observations'

const CAMERA_FILE = 'Trip review cameras.json'
const MAX_CAMERAS_BYTES = 256_000

// Unverified starting views belong only to this pack. Never auto-save one.
function estimatesFor(text: string | undefined, pictures: Map<number, Blob>) {
  if (text && text.length <= MAX_CAMERAS_BYTES) {
    try {
      return readTripCameras(text, { width: 1280, height: 720 })
        .filter((candidate) => pictures.has(candidate.time))
        .sort((a, b) => a.time - b.time)
    } catch {
      // Allow inspecting photos despite a malformed optional camera file.
    }
  }
}

const STILLS = 'michael:stills/'
const timeOf = (file: string) => /^frames\/(\d{1,4})\.jpg$/i.exec(file)?.[1]

/** The shared dev page ships without film. A private portable copy may
 * contain selected stills in an inert element outside the code bundle.
 * The ZIP version opens on either page, entirely in this browser. */
export function photoBindings() {
  type SetOfStills = Map<number, Blob>
  const sources = new Map<string, SetOfStills>()
  const install = (pictures: SetOfStills, cameras?: string, base = false): Stills => {
    if (!pictures.size) throw Error('No matched frames found. Choose the Nevada matched stills ZIP.')
    const src = STILLS + (base ? 'built-in' : (crypto.randomUUID?.() ?? String(Math.random())))
    if (!base) for (const key of sources.keys()) if (key !== STILLS + 'built-in') sources.delete(key)
    sources.set(src, pictures)
    return { src, times: [...pictures.keys()].sort((a, b) => a - b), estimates: estimatesFor(cameras, pictures) }
  }
  const bundled = () => {
    const source = document.getElementById('pgmaps-trip-stills')?.textContent
    if (!source) return null
    try {
      const imgs = JSON.parse(source)
      const all: SetOfStills = new Map()
      for (const t of frameTimes)
        if (imgs[t]) {
          const view = fromBase64(imgs[t])
          all.set(t, new Blob([view], { type: 'image/jpeg' }))
        }
      return install(all, document.getElementById('pgmaps-trip-cameras')?.textContent ?? undefined, true)
    } catch {
      return null
    }
  }
  const open = async (buffer: ArrayBuffer) => {
    const { unzipSync } = await import('fflate')
    let total = 0
    const files = unzipSync(new Uint8Array(buffer), {
      filter: (f) => {
        if (f.name === CAMERA_FILE)
          return f.compression === 0 && f.size === f.originalSize && f.size <= MAX_CAMERAS_BYTES
        const time = timeOf(f.name)
        if (
          !time ||
          !frameTimes.includes(Number(time)) ||
          f.compression !== 0 ||
          f.size !== f.originalSize ||
          f.size > 2e6
        )
          return false
        total += f.size
        return total <= 96e6
      },
    })
    const all: SetOfStills = new Map()
    for (const [name, bytes] of Object.entries(files)) {
      if (timeOf(name) && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
        all.set(Number(timeOf(name)), new Blob([bytes.slice().buffer], { type: 'image/jpeg' }))
    }
    const metadata = files[CAMERA_FILE]
    return install(all, metadata ? new TextDecoder().decode(metadata) : undefined)
  }
  const decodeFrame = async (request: FrameRead, signal: AbortSignal) => {
    const { src, time, width } = request
    if (!src.startsWith(STILLS)) return readVideoFrame(request, signal)
    const pic = sources.get(src)?.get(time)
    if (!pic) throw Error('This still is unavailable. Link the original video to inspect any second.')
    const w = Math.min(width, 1280)
    const bitmap = await createImageBitmap(pic, { resizeWidth: w, resizeHeight: Math.round((w * 9) / 16) })
    try {
      signal.throwIfAborted()
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const c = canvas.getContext('2d')!
      c.drawImage(bitmap, 0, 0)
      return c.getImageData(0, 0, canvas.width, canvas.height)
    } finally {
      bitmap.close()
    }
  }
  // Adjacent strips share thirteen thumbnails. Keep at most ~1.2 MB of
  // 16:9 previews for the current file, never full-resolution images.
  let cache = { src: '', previews: new RecentCache<number, Pixels>(32) }
  const read = async (request: FrameRead, signal: AbortSignal) => {
    signal.throwIfAborted()
    if (cache.src !== request.src) cache = { src: request.src, previews: new RecentCache<number, Pixels>(32) }
    if (request.width !== 128 || (request.src.startsWith(STILLS) && !sources.has(request.src)))
      return decodeFrame(request, signal)
    const { previews } = cache
    const prior = previews.get(request.time)
    if (prior) return prior
    const pixels = await decodeFrame(request, signal)
    signal.throwIfAborted()
    previews.set(request.time, pixels)
    return pixels
  }
  return [
    [stillsReaderAtom, { open, bundled }],
    [frameBindings[0][0], { ...frameBindings[0][1], read }],
    frameBindings[1],
  ] as const
}
