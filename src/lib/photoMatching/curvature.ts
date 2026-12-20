import { EARTH_RADIUS_METERS } from '@/lib/forestry/terrain/terrain'

export function earthCurvatureDropMeters(distance: number, refraction = 0.13): number {
  return ((1 - refraction) * distance * distance) / (2 * EARTH_RADIUS_METERS)
}
