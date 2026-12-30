import { fetchJson } from '@/lib/fetchJson'
import { FORECAST_HOURS, liveGrid, VISIBLE_HISTORY } from '../forecast/request'
import { sampleField } from '../forecast/sample'
import { BC_REPLAY_BOUNDS, BC_REPLAY_TIME, type ForecastBounds, type ForecastGrid } from '../forecast/types'
import { closest, HOUR } from '../time'

const API = 'https://air-quality-api.open-meteo.com/v1/air-quality'
const INVALID = 'Open-Meteo returned incomplete or inconsistent CAMS data.'

export const CAMS_FIELDS = {
  pm25: {
    variable: 'pm2_5',
    label: 'PM2.5',
    title: 'CAMS PM2.5',
    units: 'µg/m³',
    decimals: 1,
    description:
      'Modelled fine particles near the surface, including smoke and other sources.\nPurple shows 100 µg/m³ or more. The probe gives the full value.',
  },
  dust: {
    variable: 'dust',
    label: 'Dust',
    title: 'CAMS dust',
    units: 'µg/m³',
    decimals: 1,
    description:
      'Modelled mineral dust near the surface. Dust can include larger particles than PM2.5.\nDark plum shows 1,000 µg/m³ or more. The probe gives the full value.',
  },
  aod: {
    variable: 'aerosol_optical_depth',
    label: 'Aerosol optical depth',
    title: 'CAMS aerosol optical depth',
    units: 'unitless',
    decimals: 3,
    description:
      'How much aerosols scatter and absorb light through the whole atmospheric column. High values can come from particles far above the ground.\nDark purple shows 2 or more. The probe gives the full value.',
  },
} as const

export type CamsField = keyof typeof CAMS_FIELDS
type Variable = (typeof CAMS_FIELDS)[CamsField]['variable']

export function isCamsField(value: unknown): value is CamsField {
  return value === 'pm25' || value === 'dust' || value === 'aod'
}

export interface SmokeFrame {
  field: CamsField
  grid: ForecastGrid
  time: number
  values: Float32Array
  count: number
  drawable: boolean
}

export interface SmokeRun {
  times: number[]
  // Keep the PM2.5 station comparison separate from the field being displayed.
  frames: SmokeFrame[]
  dust?: SmokeFrame[]
  aod?: SmokeFrame[]
  available: CamsField[]
  replay?: true
}

/** One location per live weather sample, NW first. Open-Meteo counts each point
 * against the public non-commercial quota, even in a batched request.
 * The BC replay packager retains the original PM2.5-only URL by default. */
export function camsRequest(bounds: ForecastBounds, mode: 'capture' | 'live' = 'capture') {
  const grid = liveGrid(bounds)
  const { north, south, west, east, width, height } = grid
  const latitude: string[] = []
  const longitude: string[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      latitude.push((north - ((north - south) * y) / (height - 1)).toFixed(4))
      longitude.push((west + ((east - west) * x) / (width - 1)).toFixed(4))
    }
  }
  const variables =
    mode === 'live'
      ? Object.values(CAMS_FIELDS)
          .map((item) => item.variable)
          .join(',')
      : CAMS_FIELDS.pm25.variable
  const url =
    API +
    '?latitude=' +
    latitude.join(',') +
    '&longitude=' +
    longitude.join(',') +
    '&hourly=' +
    variables +
    '&domains=cams_global&cell_selection=nearest&timezone=UTC&timeformat=unixtime' +
    '&past_hours=' +
    VISIBLE_HISTORY +
    '&forecast_hours=' +
    FORECAST_HOURS
  return { grid, url }
}

interface Point {
  location_id?: number
  hourly_units?: Partial<Record<Variable | 'time', string>>
  hourly?: Partial<Record<Variable | 'time', unknown>>
}

// Reject incompatible units and truncated products independently. An optional
// field missing at just one location leaves a transparent hole at that point.
function parseFrames(points: Point[], grid: ForecastGrid, times: number[], field: CamsField) {
  const { variable } = CAMS_FIELDS[field]
  const { width } = grid
  const frames = times.map(
    (time): SmokeFrame => ({
      field,
      grid,
      time,
      values: new Float32Array(points.length).fill(NaN),
      count: 0,
      drawable: false,
    }),
  )
  for (const [i, point] of points.entries()) {
    const values = point.hourly?.[variable]
    if (values === undefined && field !== 'pm25') continue
    const unit = point.hourly_units?.[variable]
    // Open-Meteo reports dimensionless AOD with an explicit empty unit.
    const validUnit = field === 'aod' ? unit === '' : /^[uμµ]g\/m[³3]$/.test(unit ?? '')
    if (!validUnit || !Array.isArray(values) || values.length !== times.length) return undefined
    for (const [j, value] of values.entries()) {
      if (typeof value !== 'number' || !Number.isFinite(Math.fround(value)) || value < 0) continue
      const frame = frames[j]
      const v = frame.values
      v[i] = value
      frame.count++
      // Bilinear sampling needs four adjacent valid cells.
      if (
        i >= width &&
        i % width &&
        Number.isFinite(v[i - 1]) &&
        Number.isFinite(v[i - width]) &&
        Number.isFinite(v[i - width - 1])
      )
        frame.drawable = true
    }
  }
  return frames
}

/** Validate a single UTC axis before accepting any product. Keep unavailable
 * cells as NaN so the renderer cannot interpolate them into clean air. */
export function parseCams(body: unknown, grid: ForecastGrid): SmokeRun {
  if (!Array.isArray(body) || body.length !== grid.width * grid.height) throw new Error(INVALID)
  const points: Point[] = body
  const seconds = points[0]?.hourly?.time
  if (!Array.isArray(seconds) || seconds.length !== VISIBLE_HISTORY + FORECAST_HOURS) throw new Error(INVALID)
  const times = seconds.map((value: unknown, i) => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value % 3600 ||
      (i && value !== seconds[i - 1] + 3600)
    )
      throw new Error(INVALID)
    return value * 1000
  })
  for (const [i, point] of points.entries()) {
    const t = point?.hourly?.time
    if (
      (point?.location_id !== undefined && point.location_id !== i) ||
      point?.hourly_units?.time !== 'unixtime' ||
      !Array.isArray(t) ||
      t.length !== times.length ||
      t.some((value, j) => value !== seconds[j])
    )
      throw new Error(INVALID)
  }
  const frames = parseFrames(points, grid, times, 'pm25')
  if (!frames) throw new Error(INVALID)
  const run: SmokeRun = { times, frames, available: ['pm25'] }
  for (const field of ['dust', 'aod'] as const) {
    if (!points.some((p) => p.hourly?.[CAMS_FIELDS[field].variable] !== undefined)) continue
    const series = parseFrames(points, grid, times, field)
    if (!series?.some((frame) => frame.drawable)) continue
    run[field] = series
    run.available.push(field)
  }
  return run
}

export function smokeFrame(run: SmokeRun, time: number | null, field: CamsField = 'pm25'): SmokeFrame | null {
  const requested = time ?? run.times[VISIBLE_HISTORY]
  const i = closest(run.times, requested)
  const series = field === 'pm25' ? run.frames : run[field]
  return i >= 0 && Math.abs(run.times[i] - requested) <= HOUR / 2 ? (series?.[i] ?? null) : null
}

/** Compare an observation only to the same UTC hour, even if a nearer
 * frame is available for playback. Use the map's spatial sampling rule. */
export function stationPm25(
  run: SmokeRun | undefined,
  station: { lng: number; lat: number },
  time: number | null,
  observed: number | null,
): number | null {
  if (!run || time === null || observed === null) return null
  const frame = run.frames[run.times.indexOf(time)]
  if (!frame?.drawable) return null
  const value = sampleField(frame.grid, frame.values, station.lng, station.lat)
  return Number.isFinite(value) ? value : null
}

// Like the weather grid, never reuse requests across an hour boundary or retry
// automatically. The full set of frames is shared by all playback positions.
const cache = new Map<string, { run: SmokeRun; expires: number }>()

export async function loadCams(bounds: ForecastBounds, signal: AbortSignal, force = false) {
  await Promise.resolve()
  signal.throwIfAborted()
  const { grid, url } = camsRequest(bounds, 'live')
  const existing = cache.get(url)
  if (!force && existing && existing.expires > Date.now()) return existing.run
  cache.delete(url)
  const timeout = AbortSignal.timeout(30000)
  const requestSignal = typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal
  try {
    const response = await fetch(url, { signal: requestSignal, cache: 'no-store' })
    if (response.status === 429) throw new Error('Open-Meteo is limiting CAMS requests. Retry later.')
    if (!response.ok) throw new Error('CAMS is unavailable (HTTP ' + response.status + ').')
    const body: unknown = await response.json()
    signal.throwIfAborted()
    const run = parseCams(body, grid)
    const current = run.times[VISIBLE_HISTORY]
    const now = Date.now()
    if (current > now || now - current > HOUR * 2)
      throw new Error('CAMS returned an unexpected forecast window. Refresh to retry.')
    if (cache.size >= 4) cache.delete(cache.keys().next().value!)
    cache.set(url, { run, expires: Math.min(current + HOUR, now + 600000) })
    return run
  } catch (error) {
    signal.throwIfAborted()
    if (timeout.aborted) throw new Error('Open-Meteo timed out while loading CAMS.')
    if (error instanceof TypeError || error instanceof SyntaxError)
      throw new Error('CAMS is unavailable from Open-Meteo.')
    throw error
  }
}

let archive: SmokeRun | undefined

/** Only called for the explicit BC replay. This capture cannot seed the live cache. */
export async function loadCamsReplay(signal?: AbortSignal, force = false): Promise<SmokeRun> {
  await Promise.resolve()
  signal?.throwIfAborted()
  if (archive && !force) return archive
  const { default: path } = await import('./cams-bc-20261229.json.gz?url')
  signal?.throwIfAborted()
  const capture = await fetchJson<{ model: string; grid: ForecastGrid; data: unknown }>(
    new URL(path, import.meta.url).href,
    signal,
  )
  signal?.throwIfAborted()
  const grid = liveGrid(BC_REPLAY_BOUNDS)
  const run = parseCams(capture.data, grid)
  if (
    capture.model !== 'cams_global' ||
    run.times[VISIBLE_HISTORY] !== BC_REPLAY_TIME ||
    !(Object.keys(grid) as (keyof ForecastGrid)[]).every((key) => grid[key] === capture.grid?.[key])
  ) {
    throw new Error('The BC PM2.5 archive does not match the paired GEM forecast.')
  }
  archive = { times: run.times, frames: run.frames, replay: true, available: ['pm25'] }
  return archive
}
