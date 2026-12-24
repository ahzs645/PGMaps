/** The trip, its vehicle and the pins, as this browser keeps them; and what the address holds. */
import { VEHICLES } from '@/lib/tripPlanner/roads'
import { EXAMPLE_TRIP, isDate, type Trip, type TripStop } from '@/lib/tripPlanner/trip'
import { TRIP_BASEMAPS, type TripBasemapId } from './basemaps'
import { toggleLayer, tripLayer } from './catalogue'
import type { PlaceRecord } from './loaders'
import { placeKind } from './places'

const KEY = 'pgmaps-trip-planner'

export interface SavedTrip {
  trip: Trip
  vehicle: string
  pins: PlaceRecord[]
}
export const freshTrip = (): SavedTrip => ({ trip: EXAMPLE_TRIP, vehicle: 'motorhome', pins: [] })

const isPlace = (value: unknown): value is Record<string, unknown> & PlaceRecord => {
  const place = value as Partial<PlaceRecord> | null
  return (
    typeof place?.id === 'string' &&
    typeof place.name === 'string' &&
    Number.isFinite(place.longitude) &&
    Number.isFinite(place.latitude)
  )
}
/** What was saved, or the example: storage can hold anything, so a trip that does not read whole is dropped. */
export function parseSavedTrip(text: string | null): SavedTrip {
  const fresh = freshTrip()
  let saved: Partial<SavedTrip> | null
  try {
    saved = JSON.parse(text ?? 'null') as Partial<SavedTrip> | null
  } catch {
    return fresh
  }
  const stops = Array.isArray(saved?.trip?.stops)
    ? (saved.trip.stops as unknown[]).filter(
        (stop): stop is TripStop & Record<string, unknown> =>
          isPlace(stop) && Number.isInteger(stop.nights) && typeof stop.detail === 'string',
      )
    : []
  return {
    trip:
      saved?.trip && typeof saved.trip.name === 'string' && isDate(saved.trip.startDate) && stops.length > 1
        ? { name: saved.trip.name, startDate: saved.trip.startDate, stops }
        : fresh.trip,
    vehicle: VEHICLES.some(({ id }) => id === saved?.vehicle) ? saved!.vehicle! : fresh.vehicle,
    pins: Array.isArray(saved?.pins) ? (saved.pins as unknown[]).filter(isPlace) : [],
  }
}
export function readSavedTrip(): SavedTrip {
  try {
    return parseSavedTrip(localStorage.getItem(KEY))
  } catch {
    return freshTrip()
  }
}
export function writeSavedTrip(saved: SavedTrip): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Private browsing or full storage: the trip lasts as long as the page.
  }
}

export interface TripView {
  layers: string[]
  places: string[]
  basemap: TripBasemapId
  /** What the page opens with: the search over it, or the layers beside it. */
  open: 'search' | 'layers' | null
}
export function readTripView(search: string): TripView {
  const params = new URLSearchParams(search)
  const list = (name: string) => (params.get(name) ?? '').split(',').filter(Boolean)
  const open = params.get('open')
  return {
    // Through the same rule as a click, so an address cannot turn on two timed layers.
    layers: list('layers')
      .filter((id) => tripLayer(id))
      .reduce<string[]>((on, id) => (on.includes(id) ? on : toggleLayer(on, id)), []),
    places: [...new Set(list('places').filter((id) => placeKind(id)))],
    basemap: TRIP_BASEMAPS.find(({ id }) => id === params.get('basemap'))?.id ?? 'map',
    open: open === 'search' || open === 'layers' ? open : null,
  }
}
/** The address for a view, keeping whatever else is in it (the table's own state, a map position). */
export function writeTripView(search: string, view: Omit<TripView, 'open'> & { panel: boolean }): string {
  const params = new URLSearchParams(search)
  const set = (name: string, value: string) => (value ? params.set(name, value) : params.delete(name))
  set('layers', view.layers.join(','))
  set('places', view.places.join(','))
  set('basemap', view.basemap === 'map' ? '' : view.basemap)
  set('open', view.panel ? 'layers' : '')
  return params.toString().replace(/%2C/g, ',')
}
