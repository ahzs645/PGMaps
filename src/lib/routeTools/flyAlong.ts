/**
 * A camera flight along a route, built on the toolkit's `route-camera.ts`: the camera looks at a
 * point a little ahead on the line, its heading eases through bends and turns across north the short
 * way, it leans forward at a fixed pitch, and with heights along the route it tilts up where the
 * ground behind rises (`terrainPitch`), so a climb never puts the camera in the hillside.
 *
 * A plan is pure: `poseAt(seconds)` gives the camera at any moment, whatever the frame rate or the
 * direction of scrubbing. With reduced motion there is no flight: the plan is a static overview
 * (`plan.overview`) the caller fits once. `web/flyAlongDriver.ts` applies a plan to a MapLibre map.
 *
 * DOM-free and Hermes-safe (`docs/route-tools.md`).
 */
import {
  blendCamera,
  routeCamera,
  terrainPitch,
  type CameraPose,
  type RouteStation,
} from '@pgmaps/geo-toolkit/calculations/route-camera'
import { bearingDegrees, cumulativeMetres, lineBounds, pointAtMetres, segmentMetres, type LngLat } from './geometry'

export type { CameraPose } from '@pgmaps/geo-toolkit/calculations/route-camera'

export interface FlyAlongOptions {
  /** Ground speed of the flight in metres a second; the duration is clamped to `minSeconds`–`maxSeconds`. */
  metresPerSecond?: number
  minSeconds?: number
  maxSeconds?: number
  /** How far ahead on the line the camera looks, in metres. */
  lookAheadMetres?: number
  /** Distance over which the heading eases through a bend. */
  turnMetres?: number
  pitch?: number
  zoom?: number
  /** Heights along the route (`RouteProfile`'s distances and elevations), for the terrain tilt. */
  elevations?: { distances: readonly number[]; elevations: readonly number[] }
  /** How far behind the target to look for rising ground, in metres. */
  clearanceRunMetres?: number
  /** Seconds to ease from the camera's starting pose onto the route. */
  introSeconds?: number
  /** No flight: the plan is a static overview of the route. */
  reducedMotion?: boolean
}

export interface FlyAlongFrame extends CameraPose {
  /** Metres along the route at this moment. */
  metres: number
  /** Share of the way along (0 to 1), for a chart's cursor. */
  fraction: number
  done: boolean
}

export interface FlyAlongPlan {
  lengthMetres: number
  durationSeconds: number
  introSeconds: number
  /** True with reduced motion, or for a route too short to fly: fit `overview.bounds` once instead. */
  static: boolean
  overview: { bounds: [number, number, number, number]; center: LngLat }
  /** The camera at `seconds` into the flight; `from` (the camera when it began) eases in over `introSeconds`. */
  poseAt(seconds: number, from?: CameraPose): FlyAlongFrame
}

export const FLY_ALONG_DEFAULTS = {
  metresPerSecond: 120,
  minSeconds: 12,
  maxSeconds: 90,
  lookAheadMetres: 150,
  turnMetres: 120,
  pitch: 60,
  zoom: 14.5,
  clearanceRunMetres: 120,
  introSeconds: 1.5,
} as const

/** Below this length there is nothing to fly. */
const SHORTEST_FLIGHT_METRES = 20

/** Route stations for `routeCamera`: repeated points dropped, each with the heading of the segment leaving it. */
export function routeStations(line: readonly LngLat[]): RouteStation[] {
  const points: LngLat[] = []
  for (const point of line) {
    const last = points[points.length - 1]
    if (!last || segmentMetres(last, point) > 0.01) points.push(point)
  }
  const cumulative = cumulativeMetres(points)
  return points.map((point, i) => ({
    point,
    metres: cumulative[i],
    bearing: bearingDegrees(
      i < points.length - 1 ? point : points[i - 1],
      i < points.length - 1 ? points[i + 1] : point,
    ),
  }))
}

function heightAt(profile: FlyAlongOptions['elevations'], metres: number): number | null {
  if (!profile || profile.distances.length < 2) return null
  const { distances, elevations } = profile
  let i = 1
  while (i < distances.length - 1 && distances[i] < metres) i++
  const a = elevations[i - 1]
  const b = elevations[i]
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  const span = distances[i] - distances[i - 1]
  const t = span > 0 ? Math.max(0, Math.min(1, (metres - distances[i - 1]) / span)) : 0
  return a + (b - a) * t
}

export function planFlyAlong(line: readonly LngLat[], options: FlyAlongOptions = {}): FlyAlongPlan {
  const o = { ...FLY_ALONG_DEFAULTS, ...options }
  const bounds = lineBounds(line) ?? [0, 0, 0, 0]
  const center: LngLat = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
  const stations = routeStations(line)
  const lengthMetres = stations.length ? stations[stations.length - 1].metres : 0
  const overview = { bounds, center }
  if (o.reducedMotion || stations.length < 2 || lengthMetres < SHORTEST_FLIGHT_METRES) {
    const pose: FlyAlongFrame = { center, bearing: 0, pitch: 0, zoom: o.zoom, metres: 0, fraction: 0, done: true }
    return { lengthMetres, durationSeconds: 0, introSeconds: 0, static: true, overview, poseAt: () => pose }
  }
  const follow = routeCamera(stations, Math.max(1, o.turnMetres))
  const points = stations.map((s) => s.point)
  const cumulative = stations.map((s) => s.metres)
  const durationSeconds = Math.min(o.maxSeconds, Math.max(o.minSeconds, lengthMetres / Math.max(1, o.metresPerSecond)))
  const introSeconds = Math.max(0, o.introSeconds)

  return {
    lengthMetres,
    durationSeconds,
    introSeconds,
    static: false,
    overview,
    poseAt(seconds, from) {
      const elapsed = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
      const fraction = Math.min(1, elapsed / durationSeconds)
      const metres = lengthMetres * fraction
      const here = follow(metres)
      const target = pointAtMetres(points, cumulative, metres + o.lookAheadMetres)
      const ahead = follow(Math.min(lengthMetres, metres + o.lookAheadMetres))
      // Halfway between the heading here and the heading at the target, the short way round north.
      const bearing = blendCamera(
        { center: here.center, bearing: here.bearing, pitch: 0, zoom: 0 },
        { center: here.center, bearing: ahead.bearing, pitch: 0, zoom: 0 },
        0.5,
      ).bearing
      let pitch = o.pitch
      const groundTarget = heightAt(o.elevations, Math.min(lengthMetres, metres + o.lookAheadMetres))
      const groundBehind = heightAt(o.elevations, Math.max(0, metres - o.clearanceRunMetres))
      if (pitch > 0 && pitch < 90)
        pitch = terrainPitch(pitch, o.clearanceRunMetres + o.lookAheadMetres, groundBehind, groundTarget)
      const pose: CameraPose = { center: target, bearing: ((bearing % 360) + 360) % 360, pitch, zoom: o.zoom }
      const eased = from && elapsed < introSeconds ? blendCamera(from, pose, elapsed / introSeconds) : pose
      return { ...eased, metres, fraction, done: fraction >= 1 }
    },
  }
}
