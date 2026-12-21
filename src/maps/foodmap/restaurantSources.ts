/** The four files a read takes, by role. */
export interface RestaurantSources {
  restaurants: string
  classifications: string
  locationOverrides: string
  geocodedLocations: string
}

/** The files as root-relative paths; the browser's bindings resolve them with `withBase`. */
export const RESTAURANT_SOURCE_PATHS: RestaurantSources = {
  restaurants: '/data/restaurants.json',
  classifications: '/data/restaurant-classifications.json',
  locationOverrides: '/data/restaurant-location-overrides.json',
  geocodedLocations: '/data/ui/restaurant-locations.json',
}
