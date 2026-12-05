import { facilityHazard, type FacilityHazard } from './spatial'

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

/**
 * The restaurants behind the food risk term, one point each with the rating the term
 * reads (`facilityHazard`, as `hazardWeight` scores it). Unknown ones are kept and
 * marked, because the term leaves them out and the map should show that it does.
 */
export function foodRiskPoints(facilities: readonly RatedFacility[]): FoodRiskPoints {
  const counts: Record<FoodRiskRating, number> = { Low: 0, Moderate: 0, High: 0, Unknown: 0 }
  const features: FoodRiskPoints['collection']['features'] = []
  facilities.forEach((facility, index) => {
    const { latitude, longitude } = facility
    if (latitude == null || longitude == null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return
    const rating = facilityHazard(facility.current_hazard_rating, facility.hazard_rating) ?? 'Unknown'
    counts[rating] += 1
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: { id: `restaurant-${index}`, name: facility.name || 'Food facility', rating },
    })
  })
  return { collection: { type: 'FeatureCollection', features }, counts }
}
