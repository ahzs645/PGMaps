import { HAZARD_HEX_COLORS } from '../../maps/foodmap/hazard'
import { VIOLATION_BUCKET_STYLES } from '../../maps/foodmap/violationBuckets'
import type { HazardRating } from '../../maps/foodmap/types'

export const VIOLATION_BAND_COLORS = VIOLATION_BUCKET_STYLES.map((bucket) => bucket.color)
export const HAZARD_RATINGS = ['Low', 'Moderate', 'High', 'Unknown'] as const
const hazardWedges: Record<HazardRating, string> = {
  Low: '#22c55e',
  Moderate: '#f59e0b',
  High: '#ef4444',
  Unknown: '#6b7280',
}
export const HAZARD_BAND_COLORS = HAZARD_RATINGS.map((rating) => hazardWedges[rating])
export function getHazardBandIndex(rating: HazardRating) {
  const index = HAZARD_RATINGS.indexOf(rating)
  return index < 0 ? HAZARD_RATINGS.indexOf('Unknown') : index
}

export const foodTitles = { violations: 'Violations', hazard: 'Hazard rating' } as const

/** Cluster wedges retain their own palette. Single points and both legends
 * read the same marker fills in the active theme. */
export function hazardBands(mode: 'dark' | 'light') {
  return HAZARD_RATINGS.map((label) => ({ label, color: HAZARD_HEX_COLORS[mode][label] }))
}

export function violationBands(mode: 'dark' | 'light') {
  return VIOLATION_BUCKET_STYLES.map(({ key, label, markerColor }) => ({ key, label, color: markerColor[mode] }))
}
