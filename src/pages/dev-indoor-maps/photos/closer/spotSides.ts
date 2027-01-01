/** The sides that a spot is seen from by the photos that show it. No DOM. */
import type { AskedSpot, Sighting } from '../sight'
import { offset } from '../walks'

export const SIDES = 12
const RAD = Math.PI / 180

export interface SpotSide {
  /** Where the camera stands from the spot, degrees from north: the middle of the side. */
  bearing: number
  /** Clearest first. */
  sightings: Sighting[]
  /** Behind the wall that the spot is on, so nobody can see it from there. */
  behind: boolean
}

/** Where a photo stands from the spot, degrees from north. */
export function bearingFrom(spot: Pick<AskedSpot, 'lng' | 'lat'>, { photo: { camera } }: Sighting) {
  const [east, north] = offset(spot, camera!)
  return (Math.atan2(east, north) / RAD + 360) % 360
}

export function sidesOf(spot: AskedSpot, sightings: readonly Sighting[]): SpotSide[] {
  const sides = Array.from({ length: SIDES }, (_, i): SpotSide => {
    const bearing = (i * 360) / SIDES
    // It points into the surface, x east and z south. That of a floor or a ceiling has no side.
    const [x, , z] = spot.facing ?? [0, 0, 0]
    const behind = x * Math.sin(bearing * RAD) - z * Math.cos(bearing * RAD) > 0.3
    return { bearing, sightings: [], behind }
  })
  for (const sighting of sightings)
    if (sighting.photo.camera)
      sides[Math.round((bearingFrom(spot, sighting) * SIDES) / 360) % SIDES].sightings.push(sighting)
  for (const side of sides) side.sightings.sort((a, b) => b.sharp - a.sharp)
  return sides
}
