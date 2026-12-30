/**
 * Trips in this browser: one IndexedDB database (`TRIPS_DATABASE`, a `work` entry in
 * STORE_CATALOGUE), a trip a row, and the streets kept for it a row of their own. Dexie's live query also hears of writes in other tabs.
 */
import Dexie, { liveQuery, type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import type { StreetMap } from '@/lib/fieldNotes/projectMaps'
import { readTrip, type Trip } from '../model'

export const TRIPS_DATABASE = 'pgmaps-trips-v1'

type StoredTrip = Trip & { updatedAt: string }

/** The streets kept for a trip, and the places they were chosen round. */
export interface TripStreets {
  tripId: string
  savedAt: string
  points: [number, number][]
  map: StreetMap
  /** The country round them at low zooms, for a small screen that shows the whole trip. */
  overview?: StreetMap
}

const db = new Dexie(TRIPS_DATABASE) as Dexie & {
  trips: Table<StoredTrip, string>
  streets: Table<TripStreets, string>
}
db.version(1).stores({ trips: 'id, updatedAt' })
db.version(2).stores({ streets: 'tripId' })

const now = () => new Date().toISOString()

/** Every trip, the last changed first. Rows are read back through the model's checks. */
export const savedTrips = liveQuery(async () =>
  (await db.trips.orderBy('updatedAt').reverse().toArray()).flatMap((row) => readTrip(row)?.trip ?? []),
)

export async function putTrip(trip: Trip) {
  await db.trips.put({ ...trip, updatedAt: now() })
  keepStoragePersistent()
}

/** Changes the stored copy, so an edit in another tab in between is kept. */
export async function changeTrip(id: string, change: (trip: Trip) => Trip) {
  await db.transaction('rw', db.trips, async () => {
    const trip = readTrip(await db.trips.get(id))?.trip
    if (!trip) throw Error('This trip was removed in another tab.')
    await db.trips.put({ ...change(trip), updatedAt: now() })
  })
  keepStoragePersistent()
}

export const removeTrip = (id: string) =>
  db.transaction('rw', db.trips, db.streets, async () => {
    await db.trips.delete(id)
    await db.streets.delete(id)
  })

export const tripStreets = (tripId: string) => liveQuery(async () => (await db.streets.get(tripId)) ?? null)

export async function putTripStreets(streets: TripStreets) {
  await db.streets.put(streets)
  keepStoragePersistent()
}

export const removeTripStreets = (tripId: string) => db.streets.delete(tripId)

export const trailMapKey = (itemId: string) => 'trail:' + itemId

/** A deleted library route no longer has a screen from which to remove its map. */
export async function removeTrailMaps(itemIds: string[]) {
  if (itemIds.length && (await Dexie.exists(TRIPS_DATABASE))) {
    await db.streets.bulkDelete(itemIds.map(trailMapKey))
  }
}
