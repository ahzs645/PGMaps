/** The plan as a PGMaps trip (`/trips`): each day's places in order, to tick off on the way. Pure and DOM-free. */
import {
  MAX_DAY_STOPS,
  MAX_STOP_NOTE,
  MAX_TRIP_DAYS,
  createStop,
  createTrip,
  newTripPartId,
  type Trip,
} from '../trips/model'
import type { TripOptions } from './model'
import { resolveTrip } from './resolve'

export function toTrip(options: TripOptions): Trip {
  const { days } = resolveTrip(options)
  return {
    ...createTrip(options.title),
    startDate: options.startDate,
    days: days.slice(0, MAX_TRIP_DAYS).map((day) => ({
      id: newTripPartId(),
      title: day.plan?.title ?? '',
      stops: (day.plan?.timeline ?? [])
        .filter((step) => step.kind === 'visit')
        .slice(0, MAX_DAY_STOPS)
        .map((step) => {
          const place = step.place ? options.places[step.place] : undefined
          const stop = createStop(place?.name || step.label, place?.at ?? null)
          // Past midnight there is no clock time to give the stop.
          const time = step.from < '24:00' ? step.from : ''
          return { ...stop, time, note: place ? step.label.slice(0, MAX_STOP_NOTE) : '' }
        }),
    })),
  }
}
