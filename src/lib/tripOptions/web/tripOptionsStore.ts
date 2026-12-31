/**
 * Trips being decided, in this browser: one IndexedDB database (a `work` entry in STORE_CATALOGUE). The trip and the
 * zip it came from are kept apart, so an edit never rewrites the package's photos.
 */
import Dexie, { liveQuery, type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { readTripOptions, type TripOptions } from '../model'

export const TRIP_OPTIONS_DATABASE = 'pgmaps-trip-options-v1'

export interface KeptPackage {
  bytes: Uint8Array
  /** Folder of the trip file in the zip. */
  root: string
}
interface TripRow {
  id: string
  title: string
  updatedAt: string
  trip: TripOptions
}

const db = new Dexie(TRIP_OPTIONS_DATABASE) as Dexie & {
  trips: Table<TripRow, string>
  packages: Table<KeptPackage & { id: string }, string>
}
// The list is read from the index alone: a trip can be megabytes.
db.version(1).stores({ trips: 'id, [updatedAt+id+title]', packages: 'id' })

export interface TripHead {
  id: string
  title: string
  updatedAt: string
}

/** Every trip kept here, the last changed first. */
export const keptTrips = liveQuery(async (): Promise<TripHead[]> => {
  const keys = await db.trips.orderBy('[updatedAt+id+title]').reverse().keys()
  return (keys as unknown as [string, string, string][]).map(([updatedAt, id, title]) => ({ id, title, updatedAt }))
})

export const keptTrip = (id: string) =>
  liveQuery(async () => {
    const row = await db.trips.get(id)
    return row ? readTripOptions(row.trip) : null
  })

export async function putTripOptions(trip: TripOptions, from?: KeptPackage) {
  const row: TripRow = { id: trip.id, title: trip.title, updatedAt: new Date().toISOString(), trip }
  await db.transaction('rw', db.trips, db.packages, async () => {
    await db.trips.put(row)
    if (from) await db.packages.put({ id: trip.id, ...from })
  })
  keepStoragePersistent()
}

/** The kept copy as it is, for merging a package opened again. */
export async function readKeptTrip(id: string): Promise<TripOptions | null> {
  const row = await db.trips.get(id)
  return row ? readTripOptions(row.trip) : null
}

export const readKeptPackage = async (id: string): Promise<KeptPackage | null> => (await db.packages.get(id)) ?? null

export const removeTripOptions = (id: string) =>
  db.transaction('rw', db.trips, db.packages, async () => {
    await db.trips.delete(id)
    await db.packages.delete(id)
  })
