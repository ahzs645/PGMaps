import type { HazardRating } from '../../maps/foodmap/types'
import type { Place } from './places'
export * from '../../../packages/map-apps/src/food-safety/visualization'

/** A timeline is a display choice. Preserve the source rating used by the dining tool. */
export type TimelinePlace = Place & {
  inspectionPeriod?: { start: Date; end: Date; rating: HazardRating; label: string }
}
export function foodRating(place: TimelinePlace) {
  return place.inspectionPeriod?.rating ?? place.dining?.rating ?? 'Unknown'
}

export function inspectionPeriod(place?: TimelinePlace) {
  return place?.inspectionPeriod
}
