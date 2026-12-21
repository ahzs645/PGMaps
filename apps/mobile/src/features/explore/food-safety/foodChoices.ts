import { haversineKm } from '@/lib/geo'
import type { Place } from '@/lib/mapApps/places'
import { diningCategory, type RouletteCategory } from '@/maps/foodmap/dining'
import { violationsSince } from '@/maps/foodmap/roulette'
import type { HazardRating } from '@/maps/foodmap/types'

export type Origin = { lng: number; lat: number }
export type FoodFilters = {
  categories: readonly RouletteCategory[]
  excluded: readonly HazardRating[]
  radius: number
  origin?: Origin
  months: number
  limit: number
}
export function foodChoices(rows: Place[], filters: FoodFilters) {
  return rows.flatMap((place) => {
    if (place.layer !== 'Food' || place.geometry?.type !== 'Point') return []
    const facts = place.dining
    // Older saved areas hold only the displayed inspection summary.
    const category = facts
      ? facts.category
      : diningCategory({ name: place.title, establishment_type: place.detail[1], facility_type: '' })
    if (!category || !filters.categories.includes(category)) return []
    const rating =
      facts?.rating ??
      (['Low', 'Moderate', 'High'] as const).find((r) => place.detail.includes('Hazard rating · ' + r)) ??
      'Unknown'
    if (filters.excluded.includes(rating)) return []
    const [lng, lat] = place.geometry.coordinates
    const distance = filters.origin ? haversineKm(filters.origin.lat, filters.origin.lng, lat, lng) : undefined
    if (filters.radius > 0 && (distance === undefined || distance > filters.radius)) return []
    const count = facts ? violationsSince(facts.inspections, filters.months) : undefined
    if (filters.limit >= 0 && (count === undefined || count > filters.limit)) return []
    return [{ place, category, rating, distance, count }]
  })
}
