import { haversineKm } from '../geo'
import { hikingRating, type TrailDetails } from './trailDetails'
import type { HikingGroups, MiniMapRow } from './miniMapIndex'

const onlineInfo = {
  label: 'About estimated terrain',
  description:
    'Open-Meteo samples the trail using the Copernicus 90 m elevation model. Small hills and steep sections can be missed. Hiking effort uses distance and uphill gain in the displayed direction. Technical riding difficulty is separate.',
  links: [
    { title: 'Elevation by Open-Meteo', url: 'https://open-meteo.com/en/docs/elevation-api' },
    {
      title: 'Hiking effort method',
      url: 'https://www.nps.gov/shen/planyourvisit/how-to-determine-hiking-difficulty.htm',
    },
  ],
}
export function terrainInfoFor(trail: TrailDetails) {
  if (!trail.terrain) return onlineInfo
  const method =
    trail.terrain === 'cop30-profile'
      ? 'Only the chart is estimated. The ascent and descent come from the provider.'
      : trail.terrain === 'cop30-parts'
        ? 'Gains and losses are summed across separate segments. Gaps are excluded.'
        : 'Climb and descent use the full set of sampled heights.'
  return {
    label: onlineInfo.label,
    description:
      'Saved offline from the Copernicus 30 m surface model. ' +
      method +
      ' Trees and short slopes can distort the estimate. Hiking effort uses distance and uphill gain only. Even a steep descent may rate Easiest.',
    links: [{ title: 'Copernicus DEM', url: 'https://registry.opendata.aws/copernicus-dem/' }, onlineInfo.links[1]],
  }
}
type Point = number[]
type Selection = Pick<MiniMapRow, 'layer' | 'lengthM' | 'difficulty' | 'trail'> & { id?: number }
export type TrailTarget = { id: number; layer: string; length: number }
export type TerrainRequest = TrailTarget & { lines(step: number, signal: AbortSignal): Promise<GeoJSON.Feature[]> }
export type TerrainEstimate = TrailTarget & { climb: number; descent: number; grade: number; profile: number[] }
export type TerrainCache = ReadonlyMap<number, TerrainEstimate>

export function terrainTarget(row: Selection | undefined, cache: TerrainCache): TrailTarget | undefined {
  if (!row?.trail || !row.id || !Number.isSafeInteger(row.id) || cache.has(row.id)) return
  const { trail, id, layer } = row
  if (trail.route || trail.climb != null || trail.profile || row.difficulty.toLowerCase() === 'chair lift') return
  const length = trail.distance || row.lengthM
  // Below one grid cell there is too little detail to estimate an ascent.
  if (length >= 90 && Number.isFinite(length)) return { id, layer, length }
}

function metres(a: Point, b: Point) {
  return haversineKm(a[1], a[0], b[1], b[0]) * 1000
}

// A tile can contain duplicate buffers, clipped fragments or a disconnected
// multipart feature. Never connect disjoint ends or extrapolate a short piece
// to the full route. Pick the single trace closest to the packaged length.
export type TrailTrace = { path: Point[]; distances: number[]; total: number }
export function trailTrace(target: TrailTarget, features: readonly GeoJSON.Feature[]) {
  let best: TrailTrace | undefined
  for (const feature of features) {
    if (Number(feature.id) !== target.id) continue
    const g = feature.geometry
    const parts = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []
    for (const path of parts) {
      if (
        path.length < 2 ||
        path.length > 100000 ||
        !path.every(([x, y]) => Number.isFinite(x) && Math.abs(x) <= 180 && Number.isFinite(y) && Math.abs(y) <= 90)
      )
        continue
      const distances = [0]
      let total = 0
      for (let i = 1; i < path.length; i++) {
        if (Math.abs(path[i][0] - path[i - 1][0]) > 180) {
          total = 0
          break
        }
        total += metres(path[i - 1], path[i])
        distances.push(total)
      }
      const delta = Math.abs(total - target.length)
      if (total > 0 && delta <= target.length * 0.05 && (!best || delta < Math.abs(best.total - target.length)))
        best = { path, distances, total }
    }
  }
  return best
}

// The chart samples are equally spaced by distance, while the line's
// vertices may be metres apart in a bend and hundreds apart on a straight.
export function tracePoint({ path, distances, total }: TrailTrace, fraction: number): [number, number] {
  const at = total * Math.min(1, Math.max(0, fraction))
  let lo = 0,
    hi = path.length - 1
  while (hi - lo > 1) {
    const middle = (lo + hi) >>> 1
    if (distances[middle] < at) lo = middle
    else hi = middle
  }
  const a = path[lo],
    b = path[hi]
  const ratio = (at - distances[lo]) / (distances[hi] - distances[lo] || 1)
  return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio]
}

export function terrainSamples(target: TrailTarget, features: readonly GeoJSON.Feature[]) {
  const best = trailTrace(target, features)
  if (!best) return
  const { total } = best
  // Open-Meteo uses Copernicus GLO-90 and accepts up to 100 points per call.
  // https://open-meteo.com/en/docs/elevation-api
  const intervals = Math.min(99, Math.max(1, Math.round(total / 90)))
  return Array.from({ length: intervals + 1 }, (_, i) => tracePoint(best, i / intervals))
}

export function terrainProfile(target: TrailTarget, response: unknown, count: number): TerrainEstimate {
  const heights = (response as { elevation?: unknown } | null)?.elevation
  if (
    !Array.isArray(heights) ||
    heights.length !== count ||
    count < 2 ||
    !heights.every((z) => Number.isFinite(z) && z >= -500 && z <= 9000)
  )
    throw Error('Incomplete elevation data.')
  const profile: number[] = heights.map((z) => Math.round(z * 10) / 10)
  let climb = 0,
    descent = 0
  for (let i = 1; i < profile.length; i++) {
    const change = profile[i] - profile[i - 1]
    if (change > 0) climb += change
    else descent -= change
  }
  const { id, layer, length } = target
  return {
    id,
    layer,
    length,
    climb,
    descent,
    grade: (100 * (profile[profile.length - 1] - profile[0])) / length,
    profile,
  }
}

export async function lookupTerrain(
  request: TerrainRequest,
  read: (url: string) => Promise<unknown>,
  signal: AbortSignal,
) {
  // Search and table selections move the camera. Give the local source a
  // chance to load the selected line before making a single external request.
  for (const [step, delay] of [0, 350, 700, 1200, 1800].entries()) {
    if (delay) await new Promise<void>((resolve) => setTimeout(resolve, delay))
    if (signal.aborted) throw Error('Cancelled')
    const points = terrainSamples(request, await request.lines(step, signal))
    if (!points) continue
    if (signal.aborted) throw Error('Cancelled')
    const axis = (index: number) => points.map((p) => p[index].toFixed(4)).join(',')
    const data = await read('https://api.open-meteo.com/v1/elevation?latitude=' + axis(1) + '&longitude=' + axis(0))
    return terrainProfile(request, data, points.length)
  }
  throw Error('The map does not contain a complete trail line in this view.')
}

export function withTerrain<T extends Selection>(row: T, cache: TerrainCache): T {
  const hit = row.id && cache.get(row.id)
  if (!hit || hit.layer !== row.layer || !row.trail || row.trail.climb != null || row.trail.profile) return row
  const { climb, descent, grade, profile } = hit
  const trail: TrailDetails = {
    ...row.trail,
    climb,
    descent: row.trail.descent ?? descent,
    grade: row.trail.grade ?? grade,
    profile,
    estimated: true,
  }
  return { ...row, trail }
}

export function terrainRows(rows: MiniMapRow[], cache: TerrainCache) {
  return cache.size ? rows.map((row) => withTerrain(row, cache)) : rows
}

export function terrainGroups(base: HikingGroups | undefined, cache: TerrainCache) {
  if (!cache.size) return base
  const result: HikingGroups = new Map(base)
  for (const { layer, id, length, climb } of cache.values()) {
    const rating = hikingRating(length, climb)
    if (!rating) continue
    const colors = new Map(result.get(layer))
    const members = colors.get(rating.color) ?? []
    if (!members.includes(id)) colors.set(rating.color, [...members, id])
    result.set(layer, colors)
  }
  return result
}
