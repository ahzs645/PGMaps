/**
 * Where the sun stands: the toolkit's `sunPosition` (NOAA's equations after Meeus, good to about 0.01° between 1800
 * and 2100) in the names the engines and reports use. The geometric centre of the disc, without refraction. Every sun
 * in PGMaps comes from that one calculation, so two renderers or a report and a map agree. Pure; no DOM or network.
 */
import { sunPosition as skyPosition } from '@pgmaps/geo-toolkit/calculations/astronomy'

export type SunPosition = {
  /** Degrees above the horizon (negative below it). */
  elevationDegrees: number
  /** Degrees clockwise from true north. */
  azimuthDegrees: number
}

export function sunPosition(instant: Date | number, place: { lng: number; lat: number }): SunPosition {
  const { altitude, azimuth } = skyPosition(new Date(instant), place.lat, place.lng)
  return { elevationDegrees: altitude, azimuthDegrees: azimuth }
}
