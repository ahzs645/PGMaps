import { HAZARD_HEX_COLORS } from '@/maps/foodmap/hazard'
import type { LegendSection } from '@/lib/mapApps/legend'

export type FacilityHazard = 'Low' | 'Moderate' | 'High'

/**
 * The first of a facility's ratings that is Low, Moderate or High: an "Unknown"
 * current rating falls back to the listed one, and neither gives `null`.
 */
export function facilityHazard(...ratings: Array<string | null | undefined>): FacilityHazard | null {
  for (const rating of ratings) {
    const normalized = (rating || '').trim().toLowerCase()
    if (normalized === 'low') return 'Low'
    if (normalized === 'moderate') return 'Moderate'
    if (normalized === 'high') return 'High'
  }
  return null
}

/** What a restaurant point says about the food risk term: its rating, or that it has none. */
export type FoodRiskRating = FacilityHazard | 'Unknown'

export const FOOD_RISK_RATINGS: readonly FoodRiskRating[] = ['Low', 'Moderate', 'High', 'Unknown']

interface RatedFacility {
  name?: string | null
  latitude: number | null
  longitude: number | null
  hazard_rating?: string | null
  current_hazard_rating?: string | null
}

export interface FoodRiskPoints {
  collection: GeoJSON.FeatureCollection<GeoJSON.Point, { id: string; name: string; rating: FoodRiskRating }>
  counts: Record<FoodRiskRating, number>
}

export const foodRiskLegendTitle = 'Food facilities by hazard rating'

/** Leave the High swatch off a map with no such sites. Unrated sites are drawn but never scored. */
export function foodRiskLegend(counts: FoodRiskPoints['counts']): LegendSection {
  return {
    title: foodRiskLegendTitle,
    entries: FOOD_RISK_RATINGS.filter((rating) => rating !== 'High' || counts.High > 0).map((rating) => ({
      label: rating === 'Unknown' ? 'Unrated (left out)' : rating,
      color: HAZARD_HEX_COLORS.light[rating],
      symbol: 'point',
      detail: counts[rating].toLocaleString(),
    })),
  }
}

export function foodRiskCounts(collection: GeoJSON.FeatureCollection) {
  const counts: FoodRiskPoints['counts'] = { Low: 0, Moderate: 0, High: 0, Unknown: 0 }
  for (const { properties } of collection.features) counts[facilityHazard(properties?.rating) ?? 'Unknown']++
  return counts
}

/**
 * The restaurants behind the food risk term, one point each with the rating the term
 * reads (`facilityHazard`, as `hazardWeight` scores it). Unknown ones are kept and
 * marked, because the term leaves them out and the map should show that it does.
 */
export function foodRiskPoints(facilities: readonly RatedFacility[]): FoodRiskPoints {
  const features: FoodRiskPoints['collection']['features'] = []
  facilities.forEach((facility, index) => {
    const { latitude, longitude } = facility
    if (latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return
    const rating = facilityHazard(facility.current_hazard_rating, facility.hazard_rating) ?? 'Unknown'
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: { id: `restaurant-${index}`, name: facility.name || 'Food facility', rating },
    })
  })
  const collection: FoodRiskPoints['collection'] = { type: 'FeatureCollection', features }
  return { collection, counts: foodRiskCounts(collection) }
}
