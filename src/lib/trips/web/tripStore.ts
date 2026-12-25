/**
 * Trips in this browser: one IndexedDB database (`TRIPS_DATABASE`, a `work` entry in
 * STORE_CATALOGUE), a trip a row. Dexie's live query also hears of writes in other tabs.
 */
import Dexie, { liveQuery, type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { readTrip, type Trip } from '../model'

export const TRIPS_DATABASE = 'pgmaps-trips-v1'

type StoredTrip = Trip & { updatedAt: string }

const db = new Dexie(TRIPS_DATABASE) as Dexie & { trips: Table<StoredTrip, string> }
db.version(1).stores({ trips: 'id, updatedAt' })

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

export const removeTrip = (id: string) => db.trips.delete(id)
