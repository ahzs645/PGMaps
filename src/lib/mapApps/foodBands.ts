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
