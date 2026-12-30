import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { metadataUrl, tileTemplate, type ImageryLayer } from './catalogue'
import type { StormCell } from './cells'

const MINUTE = 60_000
const DAY = 1440 * MINUTE

interface Period {
  start: number
  end: number
  step: number
}
type Plumes = FeatureCollection<Polygon | MultiPolygon, { Density: string; End_: string; Start: string }>

export interface Frames {
  times: number[]
  run: number | null
  /** Historical GIBS periods stay available when another clock drives a replay. */
  archive?: Period[]
  plumes?: Map<number, Plumes>
}

export interface ImageryStatus {
  state: 'loading' | 'ready' | 'unavailable' | 'error'
  /** Requested valid time and model run. The timeline can move before the map. */
  time: number | null
  run: number | null
  /** Previously loaded frame still drawn while its replacement is loading. */
  shown?: { time: number; run: number | null }
  /** Age of the observed UTC land pass, with missing strips left transparent. */
  passAgeDays?: number
  times: readonly number[]
  stale: boolean
  message: string
  cells?: readonly StormCell[]
}

export const NO_FRAME = { time: null, run: null, times: [], stale: false } as const

export function frameStamp(time: number, daily = false) {
  const iso = new Date(time).toISOString()
  if (daily) return iso.slice(0, 10) + ' UTC'
  return iso.slice(0, time % 60_000 ? 19 : 16).replace('T', ' ') + 'Z'
}

export function staleMessage(product: ImageryLayer) {
  return product.forecast ? 'Older model run.' : 'Source update overdue.'
}

// Month/year intervals are calendar quantities. Interpreting one as a fixed
// number of hours would invent dates.
function duration(text: string) {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(text)
  if (!match) return 0
  const [, days, hours, minutes, seconds] = match.map(Number)
  return (days || 0) * DAY + ((hours || 0) * 60 + (minutes || 0)) * MINUTE + (seconds || 0) * 1000
}

function utc(text: string) {
  return /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/.test(text)
    ? Date.parse(text)
    : NaN
}

function periods(text: string): Period[] {
  const list: Period[] = []
  for (const item of text.split(',')) {
    const parts = item.trim().split('/')
    if (parts.length !== 1 && parts.length !== 3) continue
    const start = utc(parts[0])
    const end = parts.length === 1 ? start : utc(parts[1])
    const step = parts.length === 1 ? 1 : duration(parts[2])
    if (Number.isFinite(start) && end >= start && step > 0 && Number.isFinite(step)) list.push({ start, end, step })
  }
  return list.sort((a, b) => a.start - b.start)
}

function lastIn({ start, end, step }: Period, limit: number) {
  return start + Math.floor((Math.min(limit, end) - start) / step) * step
}

function latestTimes(list: Period[], until: number, count: number) {
  const results = new Set<number>()
  for (let i = list.length - 1; i >= 0 && results.size < count; --i) {
    const p = list[i]
    for (let time = lastIn(p, until); time >= p.start && results.size < count; time -= p.step) results.add(time)
  }
  return Array.from(results).sort((a, b) => a - b)
}

function dimension(block: string, name: string) {
  for (const match of block.matchAll(/<(?:Dimension|Extent)\b([^>]*)>([^<]*)<\/(?:Dimension|Extent)>/gi)) {
    if (/\bname=["']([^"']+)["']/i.exec(match[1])?.[1].toLowerCase() === name) {
      const value = /\bdefault=["']([^"']+)["']/i.exec(match[1])?.[1]
      return { body: match[2], defaultTime: value && Number.isFinite(utc(value)) ? utc(value) : null }
    }
  }
}

export function readFrames(product: ImageryLayer, xml: string, now: number): Frames {
  const source = product.source
  if (source.service === 'gibs') {
    const archive = periods(/<Domain>([^<]*)<\/Domain>/.exec(xml)?.[1] ?? '')
    // Keep up to 240 published dates for land passes, a month of other
    // daily products and about a day of satellite scans.
    const count = product.group === 'Land observations' ? 240 : source.daily ? 30 : product.id === 'imerg' ? 96 : 144
    return { times: latestTimes(archive, now, count), archive, run: null }
  }
  if (source.service !== 'wms') throw new Error('Expected raster metadata.')
  // Select the exact child, avoiding sibling products and enclosing groups.
  const name = [...xml.matchAll(/<Name>\s*([^<\s]+)\s*<\/Name>/gi)].find(
    (match) => match[1] === source.layer || match[1].split(':').pop() === source.layer,
  )
  if (!name) return { times: [], run: null }
  const layer = xml
    .slice(name.index)
    .split('</Layer>', 1)[0]
    .split(/<Layer\b/, 1)[0]
  const range = dimension(layer, 'time')
  const run = product.forecast ? (dimension(layer, 'reference_time')?.defaultTime ?? null) : null
  const ranges = periods(range?.body ?? '')
  if (product.group === 'Satellite') {
    const count = Math.max(56, Math.floor(1440 / product.cadenceMinutes))
    return { times: latestTimes(ranges, now, count), run, archive: ranges }
  }
  return { times: latestTimes(ranges, product.forecast ? Infinity : now, 512), run }
}

// NOAA HMS uses a UTC day of year, not a month and day.
function smokeTime(text: string) {
  const match = /^(\d{4})(\d{3})\s+([01]\d|2[0-3])([0-5]\d)$/.exec(text)
  if (!match) return NaN
  const [, year, day, hour, minute] = match.map(Number)
  const time = Date.UTC(year, 0, day, hour, minute)
  return new Date(time).getUTCFullYear() === year ? time : NaN
}

export function readSmoke(data: Plumes): Frames {
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Invalid HMS response.')
  const plumes = new Map<number, Plumes>()
  for (const feature of data.features) {
    if (feature.geometry?.type !== 'Polygon' && feature.geometry?.type !== 'MultiPolygon') continue
    const end = smokeTime(feature.properties?.End_)
    if (!Number.isFinite(end) || !(smokeTime(feature.properties?.Start) <= end)) continue
    if (!plumes.has(end)) plumes.set(end, { type: 'FeatureCollection', features: [] })
    plumes.get(end)?.features.push(feature)
  }
  return { times: Array.from(plumes.keys()).sort((a, b) => a - b), run: null, plumes }
}

export async function fetchFrames(product: ImageryLayer, signal: AbortSignal): Promise<Frames> {
  const url = metadataUrl(product)
  const get = async (href: string) => {
    const response = await fetch(href, { signal, cache: 'no-cache' })
    if (!response.ok) throw new Error(`Metadata request failed (${response.status}).`)
    return response
  }
  if (product.source.service !== 'hms') {
    const frames = readFrames(product, await (await get(url)).text(), Date.now())
    // Subdaily GIBS domains can advance ahead of the projected tiles. Check
    // one tile header per candidate instead of requesting a screen of 404s.
    if (product.source.service === 'gibs' && !product.source.daily && frames.times.length) {
      for (let i = 0; i < 6 && frames.times.length; i++) {
        const time = frames.times[frames.times.length - 1]
        const tile = tileTemplate(product, time, null).replace('{z}/{y}/{x}', '0/0/0')
        const check = await fetch(tile, { method: 'HEAD', signal })
        if (check.ok && check.headers.get('Content-Type')?.startsWith('image/')) return frames
        if (check.status !== 404) break
        frames.times.pop()
      }
      throw new Error('No recent tiles published.')
    }
    return frames
  }
  // Hosted feature layers may cap a busy day's observations. Read all pages.
  const data: Plumes = { type: 'FeatureCollection', features: [] }
  for (let offset = 0; ; ) {
    const page = await (await get(`${url}&orderByFields=FID&resultOffset=${offset}&resultRecordCount=1000`)).json()
    if (!Array.isArray(page?.features)) throw new Error('Could not read smoke plumes.')
    data.features.push(...page.features)
    if (!page.exceededTransferLimit && !page.properties?.exceededTransferLimit && page.features.length < 1000) break
    if (!page.features.length || data.features.length >= 50_000) throw new Error('Incomplete smoke observations.')
    offset += page.features.length
  }
  return readSmoke(data)
}

function observationTime(frames: Frames, target: number) {
  for (let i = frames.times.length - 1; i >= 0; --i) {
    if (frames.times[i] <= target) return frames.times[i]
  }
  const archive = frames.archive
  if (archive) {
    for (let i = archive.length - 1; i >= 0; --i) {
      if (archive[i].start <= target) return lastIn(archive[i], target)
    }
  }
  return null
}

/** Forecasts use the nearest valid hour. Never bring a later observation backwards. */
export function resolveFrame(
  product: ImageryLayer,
  frames: Frames,
  requested: number | null,
  now: number,
): ImageryStatus {
  const { times, run } = frames
  const latest = times[times.length - 1]
  if (!times.length)
    return {
      ...NO_FRAME,
      run,
      state: 'unavailable',
      message: product.id === 'smoke' ? 'No dated plumes reported.' : 'No frame times published.',
    }
  const target = requested ?? now
  const lag = product.lagMinutes * MINUTE
  const cadence = product.cadenceMinutes * MINUTE
  const stale = (product.forecast ? now - (run ?? latest) : now - latest) > lag
  const common = { run, times, stale }
  let time: number | null
  if (product.forecast) {
    time = times.reduce((best, t) => (Math.abs(t - target) < Math.abs(best - target) ? t : best))
    // A 24-hour accumulation can seed playback at run +24 h, but it must
    // never be displayed at an earlier hour under another layer's clock.
    if (
      requested !== null &&
      (target < times[0] || target > latest || Math.abs(time - target) > Math.max(cadence, 90 * MINUTE))
    )
      time = null
  } else {
    time = observationTime(frames, target)
    if (requested !== null && time !== null) {
      const elapsed = target - time
      // A dated land pass must never be carried onto a different UTC day,
      // even while the next day's imagery is still being processed.
      const overdue = time === latest && product.group !== 'Land observations' ? elapsed > lag : elapsed >= cadence
      if (target > now || overdue) time = null
    }
  }
  if (time === null)
    return { ...common, time, state: 'unavailable', message: 'No frame at this time. Use this layer’s timeline.' }
  const message = stale ? staleMessage(product) : ''
  return { ...common, time, state: 'ready', message }
}
