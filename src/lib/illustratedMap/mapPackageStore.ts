/**
 * Imported map packages, kept in the browser (IndexedDB) and nowhere else. What each is called is
 * apart from its map, so listing them does not read tens of megabytes.
 */
import Dexie, { type Table } from 'dexie'
import type { MapPackage } from './mapPackage'

export interface StoredMapPackage {
  /** The start of the map's checksum: the same map imported again replaces itself. */
  id: string
  name: string
  info: MapPackage
  savedAt: string
}

class MapPackageDatabase extends Dexie {
  packages!: Table<StoredMapPackage, string>
  maps!: Table<{ id: string; html: Blob }, string>
  constructor() {
    super('pgmaps.illustrated-map-packages.v1')
    this.version(1).stores({ packages: 'id, name', maps: 'id' })
  }
}

let database: MapPackageDatabase | null = null
const db = () => (database ??= new MapPackageDatabase())

export const listMapPackages = () => db().packages.orderBy('name').toArray()
export const mapPackageHtml = async (id: string) => (await db().maps.get(id))?.html
export const saveMapPackage = (stored: StoredMapPackage, html: Blob) =>
  db().transaction('rw', db().packages, db().maps, async () => {
    await db().packages.put(stored)
    await db().maps.put({ id: stored.id, html })
  })
export const deleteMapPackage = (id: string) =>
  db().transaction('rw', db().packages, db().maps, async () => {
    await db().packages.delete(id)
    await db().maps.delete(id)
  })
