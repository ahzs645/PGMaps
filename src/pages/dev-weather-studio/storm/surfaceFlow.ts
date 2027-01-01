import type { ForecastGrid } from '../forecast/types'
import type { RadarVolume, StormSurfaceFlow } from '../radar-volume/types'
import { HOUR } from '../time'

type Case = 'el-reno' | 'pacific' | 'milton'
type Scan = Pick<RadarVolume, 'time' | 'site' | 'bounds'>
type WindRecord = { time: string; u: (number | null)[]; v: (number | null)[]; gust?: (number | null)[] }
interface SurfaceArchive {
  provider: string
  sourceUrl: string
  issuedAt?: string
  grid: ForecastGrid
  frames: WindRecord[]
}

// Keep extra grids out of the map bundle. Only the three built-in studies can request them.
const files = import.meta.glob<SurfaceArchive>('./*-wind.json', { import: 'default' })
const sites: Record<Case, string> = { 'el-reno': 'KTLX', pacific: 'GOES-18', milton: 'GOES-16' }
const invalid = 'Wind grid missing or incompatible with this replay.'

export function decodeSurfaceFlow({ provider, sourceUrl, issuedAt, grid, frames }: SurfaceArchive): StormSurfaceFlow[] {
  const { width, height, west, south, east, north } = grid
  const issued = issuedAt == null ? undefined : Date.parse(issuedAt)
  if (
    !provider ||
    !sourceUrl.startsWith('https://') ||
    !(east > west && north > south) ||
    ![width, height].every((n) => Number.isInteger(n) && n >= 2 && n <= 256)
  )
    throw Error(invalid)
  function load(data: WindRecord['u'], min: number, max: number) {
    if (data.length !== width * height) throw Error(invalid)
    return Float32Array.from(data, (v) => (v != null && Number.isFinite(v) && v >= min && v <= max ? v : NaN))
  }
  return frames.map((record) => {
    const time = Date.parse(record.time)
    if (!Number.isFinite(time) || (issued !== undefined && !(issued <= time))) throw Error(invalid)
    const u = load(record.u, -150, 150)
    const v = load(record.v, -150, 150)
    if (!u.some((x, i) => Number.isFinite(x) && Number.isFinite(v[i]))) throw Error(invalid)
    const gust = record.gust && load(record.gust, 0, 600)
    return { time, issuedAt: issued, level: 'surface', provider, sourceUrl, grid, u, v, gust }
  })
}

/** The closest RTMA hourly analysis may be later than the first radial.
 * GFS uses the last forecast valid at or before the GOES scan. */
export function surfaceAt(key: Case, frames: StormSurfaceFlow[], scan: Scan) {
  if (scan.site !== sites[key]) return
  const time = Date.parse(scan.time)
  const [w, s, e, n] = scan.bounds
  let best: StormSurfaceFlow | undefined
  for (const frame of frames) {
    const { west, east, north, south } = frame.grid
    if (!(west <= w && east >= e && south <= s && north >= n)) continue
    const lag = time - frame.time
    const valid = key === 'el-reno' ? Math.abs(lag) <= HOUR / 2 : lag >= 0 && lag < HOUR
    if (valid && (!best || Math.abs(lag) < Math.abs(time - best.time))) best = frame
  }
  return best
}

export async function withSurfaceFlow<T extends Scan>(
  key: Case,
  scans: Promise<T[]>,
): Promise<(T & { surfaceFlow: StormSurfaceFlow | null })[]> {
  const wind = files['./' + key + '-wind.json']?.()
    .then(decodeSurfaceFlow)
    // A separate missing wind file must never hide the radar or GOES retrievals.
    .catch(() => [])
  const [series, frames] = await Promise.all([scans, wind ?? []])
  return series.map((scan) => ({ ...scan, surfaceFlow: surfaceAt(key, frames, scan) ?? null }))
}
