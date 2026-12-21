import { miniMapCamera, type MiniAppManifest } from './miniApp'
import { miniMapDistance } from './miniMapIndex'
import { boundsFor } from './places'
import { prepareLoopSearch, type TrailLoop, type TrailLoopGoal } from './trailLoop'
import type { Point, LoopSearch, LoopSection } from './trailLoopGraph'
import type { TrailTiles } from './trailTiles'

export const loopStarts = [
  { value: 'here', label: 'My location' },
  { value: 'centre', label: 'Map centre' },
] as const
export const loopTargets = [
  { value: 'distance', label: 'Distance' },
  { value: 'time', label: 'Time' },
] as const
export type LoopStart = (typeof loopStarts)[number]['value']
export type LoopTarget = (typeof loopTargets)[number]['value']
export { loopLimits } from './trailLoop'
export const loopNote = 'Estimated at 4 km/h, without hills or stops. Check access and conditions before hiking.'
export const noMatchingLoop =
  'No loop fits this target. Your trail choices are kept. Adjust distance or time to try again.'
export const noConnectedLoop = 'No connected loop near this target. Try a different distance, time or start.'
export const updatingLoop = 'Updating loop…'
export const loopHint = 'Tap a trail to edit the loop.'
export const loopPickHint = 'Tap a trail on the map to include it in your loop.'
export const noTrailHere = 'No eligible hiking trail here. Try closer to the start or zoom in and tap a trail.'
export const locationUnavailable = 'Location unavailable. Allow location access or choose Map centre.'
export const loopColour = '#8b36ed'
export const loopHighlight = '#f97316'
export const loopExcluded = '#dc2626'
export const loopIncluded = '#007f73'
export const loopStrokes = [
  { id: 'loop-outline', color: '#ffffff', width: 8 },
  { id: 'loop-path', color: loopColour, width: 4.5 },
]
export function loopSummary(loop: TrailLoop) {
  return miniMapDistance({ lengthM: loop.metres }) + ' · ' + loop.minutes + ' min'
}
export function loopTrailLabel({ names, approachMetres }: Pick<TrailLoop, 'names' | 'approachMetres'>) {
  const count = names.length
  const title = count ? count + (count === 1 ? ' trail' : ' trails') : 'Loop details'
  return approachMetres > 0 ? title + ' · ' + Math.ceil(approachMetres) + ' m retraced' : title
}
export function loopStartLabel(loop: TrailLoop, start: LoopStart) {
  return 'Start ' + Math.round(loop.startDistance) + (start === 'centre' ? ' m from centre' : ' m away')
}
export function loopBounds(loop: TrailLoop) {
  return boundsFor({ type: 'LineString', coordinates: loop.path })!
}

export function sectionLabel(section: LoopSection) {
  return (section.name || 'Unnamed section') + ' · ' + miniMapDistance({ lengthM: section.metres })
}

// Pick on the local graph, including bends. A map tile can be clipped or
// overlap unrelated trails. Use the same 18-point tolerance on both clients.
export function pickLoopSection(loop: Pick<TrailLoop, 'sections'>, [lon, lat]: Point, zoom: number) {
  const dy = 40030174 / 360
  const dx = dy * Math.cos((lat * Math.PI) / 180)
  let nearest: LoopSection | undefined
  let best = Math.min(70, (18 * dx * 360) / (512 * 2 ** zoom))
  for (const part of loop.sections) {
    for (let i = 1; i < part.path.length; i++) {
      const a = part.path[i - 1],
        b = part.path[i]
      const x = (lon - a[0]) * dx,
        y = (lat - a[1]) * dy
      const vx = (b[0] - a[0]) * dx,
        vy = (b[1] - a[1]) * dy
      const length2 = vx * vx + vy * vy
      if (!length2) continue
      const t = Math.max(0, Math.min(1, (x * vx + y * vy) / length2))
      const distance = Math.hypot(x - t * vx, y - t * vy)
      if (distance < best) {
        best = distance
        nearest = part
      }
    }
  }
  return nearest
}

export type Suggestions = { search: LoopSearch; options: TrailLoop[] }
export type LoopRequest = {
  manifest: MiniAppManifest
  layers: string[]
  tiles(): TrailTiles | Promise<TrailTiles>
  locate(): Promise<Point>
  goal: TrailLoopGoal
  pickOnly?: boolean
  finish(result: Suggestions | { error: string }): void
}

export function hikingLocation(
  fix: { lon: number; lat: number; accuracyM: number | null; at: number } | null,
  now: number,
): Point {
  if (!fix || !miniMapCamera([-180, -90, 180, 90], fix, now)) throw Error(locationUnavailable)
  if (fix.accuracyM != null && fix.accuracyM > 100)
    throw Error('Location is too approximate. Wait for a better fix or choose Map centre.')
  return [fix.lon, fix.lat]
}

// Both clients pass in a local archive and a single user-requested start.
// Alternatives retain that start even after the camera fits the first result.
export async function readLoop(request: LoopRequest, signal: AbortSignal) {
  let result: Suggestions | { error: string }
  try {
    const { layers, manifest, goal } = request
    if (!layers.length) throw Error('Show a hiking trail layer in the legend first.')
    const origin = await request.locate()
    if (signal.aborted) return
    const [x, y] = origin
    const [w, s, e, n] = manifest.bounds
    if (x < w || x > e || y < s || y > n)
      throw Error('Start outside this map. Centre the map on a nearby trail and choose Map centre.')
    const tiles = await request.tiles()
    const search = await prepareLoopSearch(tiles, layers, origin, goal, signal)
    const options = request.pickOnly ? [] : search()
    result = { search, options }
  } catch (error) {
    result = { error: error instanceof Error ? error.message : 'Could not plan a loop. Try another start or target.' }
  }
  if (!signal.aborted) request.finish(result)
}
