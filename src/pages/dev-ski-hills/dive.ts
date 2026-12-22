/**
 * Going from the map into the ride where the map runs out of zoom (docs/ski-hills.md, Into the ride): whether the
 * wheel is still being turned, which way is down, and the place in the address. DOM-free and network-free.
 */
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import { inRing } from '@/lib/lidar/cropRegion'

/** The button is offered from here in, where single trees stand apart. */
export const DIVE_LEAST_ZOOM = 16
/** Wheel travel past the closest zoom that goes in: about four notches, so arriving at the limit never does. */
export const DIVE_WHEEL_PX = 400
/** A pause this long starts the count again. */
export const DIVE_PAUSE_MS = 900

export type Push = { travel: number; at: number }

/** The wheel's travel past the limit so far. Turning back out, or a pause, starts again. */
export function pushFurther(push: Push | null, deltaY: number, deltaMode: number, at: number): Push {
  // Lines and pages, as Firefox counts, in pixels.
  const pixels = deltaY * (deltaMode === 1 ? 33 : deltaMode === 2 ? 400 : 1)
  if (pixels >= 0) return { travel: 0, at }
  const going = push && at - push.at <= DIVE_PAUSE_MS ? push.travel : 0
  return { travel: going - pixels, at }
}

/** The way down from a place, degrees clockwise from north, from ground heights the same distance off each way. */
export function downhillBearing(heights: { north: number; east: number; south: number; west: number }): number | null {
  const east = heights.west - heights.east
  const north = heights.south - heights.north
  if (!Number.isFinite(east + north) || Math.hypot(east, north) < 0.5) return null
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
}

/** What the page's camera frames last before the ride (`FramingSubject`): close behind the place, looking down the hill as the rider will. */
export function diveSubject(at: GroundPoint, bearing: number | null) {
  return { key: `dive:${at[0]}:${at[1]}`, points: [at], bearing, pitch: 70, maxZoom: 18 }
}

export const placeInAddress = ([lng, lat]: readonly [number, number, ...number[]]) =>
  `${lng.toFixed(6)},${lat.toFixed(6)}`

/** A place from the address, or null for anything that is not one on this hill. */
export function placeFromAddress(
  text: string | null,
  boundary: ReadonlyArray<readonly number[]>,
): [number, number] | null {
  const parts = text?.split(',').map(Number) ?? []
  if (parts.length !== 2 || !parts.every(Number.isFinite)) return null
  const [lng, lat] = parts
  return onHill(lng, lat, boundary) ? [lng, lat] : null
}

export const onHill = (lng: number, lat: number, boundary: ReadonlyArray<readonly number[]>) =>
  inRing(
    lng,
    lat,
    boundary.map((point) => [point[0], point[1]] as const),
  )
