import { ratingLabel, rateTrail, type RatingId } from './trailRatings'
import { formatDuration } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { miniMapCamera, type MiniAppManifest } from './miniApp'
import { miniMapDistance } from './miniMapIndex'
import { miniMapHits } from './miniMapSelection'
import { boundsFor } from './places'
import { prepareLoopSearch, type TrailLoop, type TrailLoopGoal } from './trailLoop'
import type { Point, LoopSearch, LoopSection } from './trailLoopGraph'
import { findTrailRoutes, type TrailRoute, type TrailRouteSearch } from './trailRoutes'
import type { TrailTiles } from './trailTiles'

export const loopStarts = [
  { value: 'here', label: 'My location' },
  { value: 'place', label: 'Choose on map' },
] as const
export const planModes = [
  { value: 'loop', label: 'Loop' },
  { value: 'route', label: 'To a place' },
] as const
export const loopTargets = [
  { value: 'distance', label: 'Distance' },
  { value: 'time', label: 'Time' },
] as const
export type LoopStart = (typeof loopStarts)[number]['value']
export type PlanMode = (typeof planModes)[number]['value']
/** A start or destination: a tapped point, or a parking lot with its own name. */
export type Place = { point: Point; name: string }
export type PlaceRole = 'start' | 'end'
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
export const locationUnavailable = 'Location unavailable. Allow location access or choose a start on the map.'
export const placeHints: Record<PlaceRole, string> = {
  start: 'Tap the map or a parking symbol to set the start.',
  end: 'Tap the map or a parking symbol to set where you are going.',
}
export const routeHint = 'Tap a lighter line to choose it.'
export const routeNote =
  'Follows mapped trails only. Time uses the Munter method (4 km/h, plus time for the hills), without stops. Check access and conditions before hiking.'
export const loopColour = '#8b36ed'
export const routeOtherColour = '#a78bda'
export const placeColours: Record<PlaceRole, string> = { start: '#16a34a', end: '#dc2626' }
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
export function loopStartLabel(loop: TrailLoop) {
  return 'Start ' + Math.round(loop.startDistance) + ' m away'
}
export function loopBounds(loop: Pick<TrailLoop, 'path'>) {
  return boundsFor({ type: 'LineString', coordinates: loop.path })!
}

/** `3.9 km · 1 h 24 min`, and the hills on a line of their own. */
export function routeSummary(route: TrailRoute) {
  return miniMapDistance({ lengthM: route.metres }) + ' · ' + formatDuration(route.minutes / 60)
}
export function routeClimb({ climb, descent }: Pick<TrailRoute, 'climb' | 'descent'>) {
  return climb == null || descent == null ? 'Climb unknown' : climb + ' m up · ' + descent + ' m down'
}
/** The whole route in the map's difficulty system. Provider ratings belong to single trails, so effort stands in. */
export function routeRating({ metres, climb, descent }: TrailRoute, rating: RatingId) {
  const id = rating === 'source' ? 'effort' : rating
  const level = rateTrail(id, { metres, climb, descent })
  return level && ratingLabel(id) + ': ' + level.label
}
/** The gaps between the chosen places and the trails, when they are worth knowing. */
export function routeGaps({ startDistance, endDistance }: Pick<TrailRoute, 'startDistance' | 'endDistance'>) {
  const parts = [
    startDistance >= 20 && Math.round(startDistance) + ' m from the start to the trail',
    endDistance >= 20 && Math.round(endDistance) + ' m from the trail to the destination',
  ].filter(Boolean)
  return parts.length ? parts.join(', ') + ' (not included).' : ''
}

type Hits = Parameters<typeof miniMapHits>[0]
/** What a tap chose as a place: the parking lot under it, or the point itself. */
export function tappedPlace(hits: Hits, manifest: MiniAppManifest, point: Point): Place {
  const row = miniMapHits(hits, manifest)[0]
  if (row?.parking) return { point: row.parking, name: row.name || 'Parking' }
  return { point, name: row?.trail && row.name ? 'Point on ' + row.name : 'Point on the map' }
}

export function sectionLabel(section: LoopSection) {
  return (section.name || 'Unnamed section') + ' · ' + miniMapDistance({ lengthM: section.metres })
}

// Pick on the local graph, including bends. A map tile can be clipped or
// overlap unrelated trails. Use the same 18-point tolerance on both clients.
export function pickLoopSection(loop: Pick<TrailLoop, 'sections'>, point: Point, zoom: number) {
  return nearestPath(loop.sections, point, zoom)
}

/** The first of the nearest lines, so a line listed first keeps a stretch it shares with another. */
export function nearestPath<T extends { path: Point[] }>(items: readonly T[], [lon, lat]: Point, zoom: number) {
  const dy = 40030174 / 360
  const dx = dy * Math.cos((lat * Math.PI) / 180)
  let nearest: T | undefined
  let best = Math.min(70, (18 * dx * 360) / (512 * 2 ** zoom))
  for (const part of items) {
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
      if (distance < best - 0.01) {
        best = distance
        nearest = part
      }
    }
  }
  return nearest
}

export type Suggestions = { search: LoopSearch; options: TrailLoop[] }
type PlanInputs = {
  manifest: MiniAppManifest
  layers: string[]
  tiles(): TrailTiles | Promise<TrailTiles>
  locate(): Promise<Point>
}
export type LoopRequest = PlanInputs & {
  goal: TrailLoopGoal
  pickOnly?: boolean
  finish(result: Suggestions | { error: string }): void
}
export type RouteRequest = PlanInputs & {
  to: Point
  finish(result: TrailRouteSearch | { error: string }): void
}
export type PlanRequest = LoopRequest | RouteRequest

export function hikingLocation(
  fix: { lon: number; lat: number; accuracyM: number | null; at: number } | null,
  now: number,
): Point {
  if (!fix || !miniMapCamera([-180, -90, 180, 90], fix, now)) throw Error(locationUnavailable)
  if (fix.accuracyM != null && fix.accuracyM > 100)
    throw Error('Location is too approximate. Wait for a better fix or choose a start on the map.')
  return [fix.lon, fix.lat]
}

async function startOf({ layers, manifest, locate }: PlanInputs, signal: AbortSignal) {
  if (!layers.length) throw Error('Show a hiking trail layer in the legend first.')
  const origin = await locate()
  if (signal.aborted) return
  if (!inside(manifest, origin)) throw Error('Start outside this map. Choose a start on the map, near a trail.')
  return origin
}
function inside({ bounds: [w, s, e, n] }: MiniAppManifest, [x, y]: Point) {
  return x >= w && x <= e && y >= s && y <= n
}

// Both clients pass in a local archive and a single user-requested start.
// Alternatives retain that start even after the camera fits the first result.
export async function readPlan(request: PlanRequest, signal: AbortSignal) {
  if ('to' in request) return readRoutes(request, signal)
  let result: Suggestions | { error: string }
  try {
    const origin = await startOf(request, signal)
    if (!origin) return
    const search = await prepareLoopSearch(await request.tiles(), request.layers, origin, request.goal, signal)
    result = { search, options: request.pickOnly ? [] : search() }
  } catch (error) {
    result = { error: error instanceof Error ? error.message : 'Could not plan a loop. Try another start or target.' }
  }
  if (!signal.aborted) request.finish(result)
}

async function readRoutes(request: RouteRequest, signal: AbortSignal) {
  let result: TrailRouteSearch | { error: string }
  try {
    if (!inside(request.manifest, request.to)) throw Error('Destination outside this map. Choose one near a trail.')
    const origin = await startOf(request, signal)
    if (!origin) return
    result = await findTrailRoutes(await request.tiles(), request.layers, origin, request.to, signal)
  } catch (error) {
    result = { error: error instanceof Error ? error.message : 'Could not find a route. Try another destination.' }
  }
  if (!signal.aborted) request.finish(result)
}
