import { fromByteArray } from 'base64-js'
import { strFromU8 } from 'fflate'
import { File, type Directory, Paths } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import { isPng } from '@/lib/offlinePacks/png'
import { withBase } from '../maps/source'
import { mediaPath } from '../projects/documents'
import { assetLimit, bindStoryMedia, type DocumentArchive } from './storyMedia'

// Generated names only. Including the expected size allows a partial or
// missing file to degrade to its caption without losing the rest of the area.
export const storyFile = /^story-(\d+)-(\d+)\.(svg|png|webp|jpe?g|mp4)$/
const extension = (path: string) => path.split('.').at(-1)!.toLowerCase()

function validContent(path: string, bytes: Uint8Array) {
  if (!bytes.length || bytes.length > assetLimit(path)) return false
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))
  switch (extension(path)) {
    case 'png':
      return isPng(bytes) && text(-8, -4) === 'IEND'
    case 'jpg':
    case 'jpeg':
      return bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217
    case 'webp':
      return (
        text(0, 4) === 'RIFF' &&
        text(8, 12) === 'WEBP' &&
        new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) + 8 === bytes.length
      )
    case 'mp4':
      return bytes.length >= 16 && text(4, 8) === 'ftyp'
    case 'svg': {
      const svg = strFromU8(bytes).trim()
      return (
        /^(?:<\?xml[^>]*>\s*)?<svg\b/i.test(svg) &&
        /<\/svg>$/i.test(svg) &&
        !/<(?:script|foreignObject|!DOCTYPE)\b|\bon\w+\s*=|\bhref\s*=\s*["'](?!#)|@import|url\((?!#)/i.test(svg)
      )
    }
    default:
      return false
  }
}

/** Published story assets are optional. Never buffer a whole response before
 * enforcing the limit, even if the host omits Content-Length. */
async function readAsset(path: string, limit: number, signal: AbortSignal) {
  const response = await fetch(withBase(path), { signal, redirect: 'error', credentials: 'omit' })
  if (!response.body) return
  const reader = response.body.getReader()
  const expected = Number(response.headers.get('content-length'))
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    if (response.status !== 200 || response.redirected || expected > limit) return
    while (!signal.aborted) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > limit) return
      chunks.push(chunk.value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  if (signal.aborted || !size || (expected && size !== expected && !response.headers.get('content-encoding'))) return
  const body = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    body.set(chunk, at)
    at += chunk.length
  }
  return validContent(path, body) ? body : undefined
}

export async function writeStoryMedia(
  dir: Directory,
  doc: DocumentArchive,
  budget: number,
  signal: AbortSignal,
  progress: (bytes: number, done: number) => void,
) {
  let bytes = 0,
    saved = 0,
    failures = 0
  for (const [i, path] of doc.assets.entries()) {
    if (signal.aborted) throw Error('Cancelled')
    if (bytes >= budget || failures >= 3) break
    if (!mediaPath(path)) continue
    const controller = new AbortController()
    const abort = () => controller.abort()
    const timeout = setTimeout(abort, 12000)
    signal.addEventListener('abort', abort)
    let pending: File | undefined
    try {
      const body = await readAsset(path, Math.min(assetLimit(path), budget - bytes), controller.signal)
      failures = 0
      if (!body || signal.aborted) continue
      // Do not let optional media crowd out the records and area index.
      if (Paths.availableDiskSpace != null && Paths.availableDiskSpace < body.length + 1_000_000) break
      pending = new File(dir, 'story-' + i + '-' + body.length + '.' + extension(path))
      await pending.write(body)
      if (pending.size !== body.length) throw Error('Incomplete media')
      pending = undefined
      bytes += body.length
      saved++
    } catch {
      if (pending?.exists) pending.delete()
      failures++
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      progress(bytes, i + 1)
    }
  }
  if (signal.aborted) throw Error('Cancelled')
  return { bytes, saved }
}

export function openStoryMedia(dir: Directory, doc: DocumentArchive) {
  const assets = new Map<string, () => Promise<string | undefined>>()
  for (const file of dir.list()) {
    if (!(file instanceof File)) continue
    const match = storyFile.exec(file.name)
    if (!match) continue
    const path = doc.assets[Number(match[1])]
    const size = Number(match[2])
    if (!mediaPath(path) || extension(path) !== match[3] || size <= 0 || size > assetLimit(path) || file.size !== size)
      continue
    assets.set(path, async () => {
      if (!file.exists || file.size !== size) return
      if (match[3] !== 'svg' && match[3] !== 'mp4') return file.uri
      // The isolated media bridge cannot read files outside its own origin.
      // Encode only the visible clip or SVG, revalidating before use.
      const data = await file.bytes()
      if (!validContent(path, data)) return
      const mime = match[3] === 'svg' ? 'image/svg+xml' : 'video/mp4'
      return 'data:' + mime + ';base64,' + fromByteArray(data)
    })
  }
  bindStoryMedia(doc, assets)
  return assets.size
}
