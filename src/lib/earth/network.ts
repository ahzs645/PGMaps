import { readArchive, imageMime, type Archive } from './archive'
import { indexDocument, type Options } from './document'
import { child, numeric, value, type Xml } from './xml'

export function networkUrl(href: string) {
  try {
    const url = new URL(href)
    if (url.protocol === 'https:' && !url.username && !url.password) return url
  } catch {
    /* Relative URLs can only resolve in the archive. */
  }
}

// Only the explicitly approved link and its opt-in tile loader use this reader.
// No credentials or redirects. Stop before buffering a large response.
async function fetchBytes(href: string, signal: AbortSignal) {
  const url = networkUrl(href)
  if (!url) throw Error('Choose an HTTPS link without embedded credentials.')
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok || !response.body) throw Error(`Link returned ${response.status}.`)
  const stream = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await stream.read()
    if (done) break
    length += value.length
    if (length > 8 * 1024 * 1024) {
      await stream.cancel()
      throw Error('Remote file exceeds 8 MiB.')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let i = 0
  for (const chunk of chunks) {
    bytes.set(chunk, i)
    i += chunk.length
  }
  return { bytes, expires: Date.parse(response.headers.get('Expires') ?? '') }
}

export async function fetchLink(href: string, signal: AbortSignal) {
  const { bytes, expires: httpExpiry } = await fetchBytes(href, signal)
  const archive = await readArchive(new URL(href).pathname.split('/').at(-1) || 'linked.kml', bytes, false, true)
  const { minimum, expires } = indexDocument(archive, { inView: () => false })
  archive.timing = { loadedAt: Date.now(), minimum, expires: Number.isFinite(expires) ? expires : httpExpiry }
  return archive
}

// Never refresh more often than the source permits. Avoid browser timeout
// overflow on far-future expiration dates and never poll a missing expiry.
export function refreshAfter(link: { refresh: number; onExpire: boolean }, archive: Archive | undefined, now: number) {
  const timing = archive?.timing
  if (!timing) return
  const due = link.refresh ? timing.loadedAt + link.refresh * 1000 : link.onExpire ? timing.expires : NaN
  const delay = Math.max(30000, Math.max(due, timing.loadedAt + timing.minimum) - now)
  if (Number.isFinite(delay) && delay <= 2147483647) return delay
}

export interface LinkView {
  west: number
  south: number
  east: number
  north: number
  width: number
  height: number
  lng: number
  lat: number
  bearing: number
  pitch: number
}

// Expand query parameters only, never a URL's scheme, host or path. View sharing is independent of loading tiles.
export function linkRequest(el: Xml, view?: LinkView) {
  const link = child(el, 'Link') ?? child(el, 'Url')
  const url = networkUrl(value(link, 'href'))
  if (!url) throw Error('Choose an HTTPS link without credentials.')
  if (!view) return url.href
  const scale = Math.min(10, Math.max(0.01, numeric(link, 'viewBoundScale', 1)))
  const padX = ((view.east - view.west) * (scale - 1)) / 2,
    padY = ((view.north - view.south) * (scale - 1)) / 2
  const vars: Record<string, string | number> = {
    bboxWest: view.west - padX,
    bboxSouth: Math.max(-90, view.south - padY),
    bboxEast: view.east + padX,
    bboxNorth: Math.min(90, view.north + padY),
    horizPixels: view.width,
    vertPixels: view.height,
    lookatLon: view.lng,
    lookatLat: view.lat,
    lookatHeading: view.bearing,
    lookatTilt: view.pitch,
    clientName: 'PGMaps',
    kmlVersion: '2.2',
  }
  const format = child(link, 'viewFormat')
    ? value(link, 'viewFormat')
    : value(link, 'viewRefreshMode') === 'onStop'
      ? 'BBOX=[bboxWest],[bboxSouth],[bboxEast],[bboxNorth]'
      : ''
  for (const query of [format, value(link, 'httpQuery')]) {
    for (const [key, template] of new URLSearchParams(query.replace(/^[?&]/, ''))) {
      const expanded = template.replace(/\[([^\]]*)\]/g, (_, token: string) => {
        if (!Object.prototype.hasOwnProperty.call(vars, token))
          throw Error('Unsupported KML view parameter [' + token + '].')
        const v = vars[token]
        return typeof v === 'number' ? String(+v.toFixed(6)) : v
      })
      url.searchParams.append(key, expanded)
    }
  }
  return url.href
}

const MAX_BYTES = 32 * 1024 * 1024
const MAX_RESOURCES = 64
const MAX_DEPTH = 4
const CONCURRENCY = 3
type Resource = Archive | Uint8Array
type Cache = Map<string, Resource>
type Branch = { source: Archive; url: URL; ancestors: string[] }
function remotePath(href: string, base: URL, archive: Archive) {
  if (!href || href.startsWith('#') || (archive.zipped && !networkUrl(href))) return
  try {
    const url = networkUrl(new URL(href, base).href)
    if (!url || url.origin !== base.origin) return
    url.hash = ''
    return url
  } catch {
    return
  }
}
function size(resource: Resource) {
  if (resource instanceof Uint8Array) return resource.byteLength
  return [...resource.files.values()].reduce((n, v) => n + v.byteLength, 0)
}

// Resolve a single explicitly approved origin, level by level. Only keep the last view's cache.
// Build the entire replacement off-map so a failure never clears a previously good scene.
export async function linkedTiles(
  root: Archive,
  href: string,
  inView: Options['inView'],
  signal: AbortSignal,
  previous?: Cache,
) {
  const base = networkUrl(href)
  if (!base) throw Error('Invalid tile origin.')
  base.hash = ''
  const cache: Cache = new Map()
  let bytes = size(root),
    skipped = 0,
    edges = 0
  const copy = (a: Archive): Archive => ({ ...a, linked: { documents: new Map(), images: new Map() } })
  const result = copy(root)
  let level: Branch[] = [{ source: result, url: base, ancestors: [base.href] }]
  const controller = new AbortController()
  const cancel = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(30000)])
  try {
    while (level.length) {
      cancel.throwIfAborted()
      const jobs = new Map<string, { url: URL; image: boolean; use: ((file: Resource) => void)[] }>()
      const next: Branch[] = []
      for (const { source, url: parent, ancestors } of level) {
        const seen = new Set<string>()
        for (const n of indexDocument(source, { inView }).places) {
          if (!n.active || n.archive !== source || (n.asset && source.files.has(n.asset))) continue
          const image = n.kind === 'GroundOverlay' || n.kind === 'ScreenOverlay'
          if (!image && n.kind !== 'NetworkLink') continue
          const url = remotePath(n.href, parent, source)
          if (!url || ancestors.includes(url.href) || (!image && ancestors.length > MAX_DEPTH)) {
            skipped++
            continue
          }
          const key = (image ? 'image ' : 'document ') + url.href
          if (seen.has(n.href)) continue
          seen.add(n.href)
          const job = jobs.get(key) ?? { url, image, use: [] as ((file: Resource) => void)[] }
          if (++edges > MAX_RESOURCES) {
            skipped++
            continue
          }
          job.use.push((file) => {
            if (file instanceof Uint8Array) source.linked!.images.set(n.href, file)
            else {
              const branch = copy(file)
              source.linked!.documents.set(n.href, branch)
              next.push({ source: branch, url, ancestors: [...ancestors, url.href] })
            }
          })
          jobs.set(key, job)
        }
      }
      const entries = jobs.entries()
      async function worker() {
        for (const [key, job] of entries) {
          cancel.throwIfAborted()
          let file = cache.get(key) ?? previous?.get(key)
          if (!file) {
            const url = job.url.href
            file = job.image ? (await fetchBytes(url, cancel)).bytes : await fetchLink(url, cancel)
            if (file instanceof Uint8Array && !imageMime(file)) throw Error('Linked image must be a raster file.')
          }
          if (!cache.has(key)) {
            bytes += size(file)
            if (bytes > MAX_BYTES) throw Error('Linked files exceed 32 MiB expanded.')
            cache.set(key, file)
          }
          for (const attach of job.use) attach(file)
        }
      }
      await Promise.all(Array.from({ length: Math.min(jobs.size, CONCURRENCY) }, worker))
      level = next
    }
    cancel.throwIfAborted()
    indexDocument(result, { inView })
    return { archive: result, cache, skipped }
  } finally {
    controller.abort()
  }
}
