/**
 * A trip: stops in order with the nights at each, the dates that follow from them, and the example the
 * page opens with. DOM and network free. Contract: docs/trip-planner.md.
 */
import { distanceKm } from '@pgmaps/geo-toolkit/calculations'

export interface TripStop {
  id: string
  name: string
  /** Where it is, in a word or two. */
  detail: string
  longitude: number
  latitude: number
  nights: number
}

export interface Trip {
  name: string
  /** `YYYY-MM-DD`: a calendar day, with no time zone. */
  startDate: string
  stops: TripStop[]
}

const stop = (id: string, name: string, detail: string, longitude: number, latitude: number, nights = 1): TripStop => ({
  id,
  name,
  detail,
  longitude,
  latitude,
  nights,
})

/** A loop of provincial park campgrounds from Prince George, at the places BC Parks maps them. */
export const EXAMPLE_TRIP: Trip = {
  name: 'So far: BC campgrounds',
  startDate: '2027-07-03',
  stops: [
    stop('start', 'Prince George', 'Start', -122.7497, 53.9171, 0),
    stop('ten-mile', 'Ten Mile Lake Park', 'North of Quesnel', -122.4478, 53.0664),
    stop('lac-la-hache', 'Lac La Hache Park', 'Cariboo', -121.6375, 51.8565),
    stop('monck', 'Monck Park', 'Nicola Lake', -120.5387, 50.1734),
    stop('inkaneep', 'Inkaneep Park', 'Oliver', -119.5432, 49.2264),
    stop('kokanee', 'Kokanee Creek Park', 'Nelson', -117.1222, 49.6089, 2),
    stop('blanket', 'Blanket Creek Park', 'South of Revelstoke', -118.0903, 50.8304),
    stop('north-thompson', 'North Thompson River Park', 'Clearwater', -120.0788, 51.629),
    stop('robson', 'Robson Meadows', 'Mount Robson Park', -119.222, 53.034),
    stop('purden', 'Purden Lake Park', 'East of Prince George', -121.9156, 53.9136),
    stop('end', 'Prince George', 'Home', -122.7497, 53.9171, 0),
  ],
}

const DAY_MS = 86_400_000
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS
export const addDays = (date: string, days: number) =>
  new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10)
export const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dayNumber(value))

/** The day each stop is reached: a stop without a night is passed through on the same day. */
export function arrivalDates(trip: Trip): string[] {
  let day = 0
  return trip.stops.map(({ nights }) => {
    const date = addDays(trip.startDate, day)
    // The first leg is driven on the start day, so a night counts after its stop.
    day += nights
    return date
  })
}
export const tripNights = (trip: Trip) => trip.stops.reduce((sum, { nights }) => sum + nights, 0)

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
export const weekdayOf = (date: string) => format(date, { weekday: 'short' }).replace('.', '')
export const dayOf = (date: string) => format(date, { month: 'short', day: 'numeric' }).replace('.', '')

export function formatDrive(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (!hours) return `${minutes} min`
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`
}
export const formatKm = (metres: number) =>
  `${metres < 9950 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000).toLocaleString('en-CA')} km`

/** The trip with a stop put where it adds the least distance in a straight line; the ends stay the ends. */
export function insertStop(trip: Trip, added: TripStop): Trip {
  const { stops } = trip
  if (stops.length < 2) return { ...trip, stops: [...stops, added] }
  const at = (s: TripStop): [number, number] => [s.longitude, s.latitude]
  let best = 1
  let least = Infinity
  for (let i = 1; i < stops.length; i++) {
    const [before, after] = [at(stops[i - 1]), at(stops[i])]
    const extra = distanceKm(before, at(added)) + distanceKm(at(added), after) - distanceKm(before, after)
    if (extra < least) {
      least = extra
      best = i
    }
  }
  return { ...trip, stops: [...stops.slice(0, best), added, ...stops.slice(best)] }
}
export const removeStop = (trip: Trip, id: string): Trip =>
  trip.stops.length > 2 ? { ...trip, stops: trip.stops.filter((s) => s.id !== id) } : trip
export const setNights = (trip: Trip, id: string, nights: number): Trip => ({
  ...trip,
  stops: trip.stops.map((s) => (s.id === id ? { ...s, nights: Math.max(0, Math.min(14, Math.round(nights))) } : s)),
})

/** A leg is the same search while its ends and the vehicle are the same. */
export const legKey = (from: TripStop, to: TripStop, vehicle: string) =>
  `${from.longitude},${from.latitude}>${to.longitude},${to.latitude}|${vehicle}`
