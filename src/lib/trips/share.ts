import { readSkiRoute } from '../share/skiRoute'
/**
 * A trip as a share: the `trip-plan` kind of the one envelope (src/lib/share/envelope.ts). The
 * whole trip travels, places included, so any PGMaps opens it without the app that made it.
 *
 *     { v: 1, kind: 'trip-plan', data: { id, name, startDate, days: [{ id, title, stops: [
 *       { id, name, at: [lng, lat], time, note, done } ] }] } }
 *
 * Empty fields are left out. A site outside PGMaps that writes this shape gives its visitors a link
 * PGMaps opens; `share.test.ts` pins one.
 */
import {
  SHARE_FILE_EXTENSION,
  ShareTooLargeError,
  shareFileText,
  shareLink,
  type ShareEnvelope,
} from '../share/envelope'
import { LIBRARY_LIST_SHARE, readSharedList, shareFileName, type SharedItem, type SharedList } from '../library/share'
import { contentHash } from '../library/hash'
import { MAX_LIST_ITEMS, MAX_NOTES_LENGTH, normaliseContent } from '../library/model'
import { dayColour, dayDate, readTrip, tripProgress, type Trip } from './model'

export const TRIP_SHARE = 'trip-plan'

export function tripEnvelope(trip: Trip): ShareEnvelope<'trip-plan'> {
  return {
    v: 1,
    kind: TRIP_SHARE,
    data: {
      id: trip.id,
      name: trip.name,
      ...(trip.startDate ? { startDate: trip.startDate } : {}),
      days: trip.days.map((day) => ({
        id: day.id,
        ...(day.title ? { title: day.title } : {}),
        stops: day.stops.map(({ id, name, at, time, note, done }) => ({
          id,
          name,
          ...(at ? { at } : {}),
          ...(time ? { time } : {}),
          ...(note ? { note } : {}),
          ...(done ? { done } : {}),
        })),
      })),
    },
  }
}

export function readSharedTrip(envelope: ShareEnvelope): { trip: Trip; skipped: number } {
  if (envelope.kind !== TRIP_SHARE) throw Error('This share is not a trip.')
  const read = readTrip(envelope.data)
  if (!read) throw Error('This shared trip is incomplete or invalid.')
  return read
}

/** A link when the trip fits one, otherwise null: send `tripShareFile`. */
export function tripShareLink(trip: Trip, origin?: string): string | null {
  try {
    return shareLink(tripEnvelope(trip), origin)
  } catch (error) {
    if (error instanceof ShareTooLargeError) return null
    throw error
  }
}

export function tripShareFile(trip: Trip): { name: string; text: string } {
  const name = trip.name ? shareFileName(trip.name) : 'trip' + SHARE_FILE_EXTENSION
  return { name, text: shareFileText(tripEnvelope(trip)) }
}

/**
 * The trip as a library list, for a reader without a trip page (PGMaps Field): one item a place, in
 * the order it is first visited, coloured and tagged by day, its visits in the notes. The list
 * keeps the trip's id, so a newer link replaces it.
 */
export function tripAsList(trip: Trip): SharedList {
  const places = new Map<string, { name: string; at: [number, number] | null; day: number; visits: string[] }>()
  trip.days.forEach((day, index) => {
    for (const stop of day.stops) {
      const key = stop.name + '|' + String(stop.at)
      const place = places.get(key) ?? { name: stop.name, at: stop.at, day: index, visits: [] }
      places.set(key, place)
      const when = [`Day ${index + 1}`, stop.time, stop.done ? 'done' : ''].filter(Boolean).join(' · ')
      place.visits.push(stop.note ? when + '\n' + stop.note : when)
    }
  })
  const items: SharedItem[] = []
  for (const place of places.values()) {
    const content = normaliseContent({
      kind: place.at ? 'waypoint' : 'note',
      title: place.name,
      notes: place.visits.join('\n'),
      tags: [`day ${place.day + 1}`],
      geometry: place.at ? { type: 'Point', coordinates: place.at } : null,
      colour: dayColour(place.day),
      source: { name: 'Shared trip' },
    })
    if (content && items.length < MAX_LIST_ITEMS) items.push({ ...content, hash: contentHash(content) })
  }
  const { stops, done } = tripProgress(trip)
  const last = dayDate(trip, trip.days.length - 1)
  const days = trip.days.map((day, index) => (day.title ? `Day ${index + 1}: ${day.title}` : '')).filter(Boolean)
  return {
    id: trip.id,
    name: trip.name || 'Shared trip',
    description: [
      trip.startDate && (trip.startDate === last ? last : `${trip.startDate} to ${last}`),
      `${stops} ${stops === 1 ? 'stop' : 'stops'}, ${done} done`,
      ...days,
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, MAX_NOTES_LENGTH),
    items,
  }
}

/** Any share a library can take: a list as it is, or a trip as a list of its places. */
export function readShareAsList(envelope: ShareEnvelope): { list: SharedList; skipped: number } {
  if (envelope.kind === LIBRARY_LIST_SHARE) return readSharedList(envelope)
  if (envelope.kind === 'ski-route') return { list: readSkiRoute(envelope).list, skipped: 0 }
  const { trip, skipped } = readSharedTrip(envelope)
  return { list: tripAsList(trip), skipped }
}
