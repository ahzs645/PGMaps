/**
 * The web's offline packs in this browser: the records in IndexedDB and the entries in the pack cache
 * (`docs/offline-packs.md`, **The web**). Reading, removing and tidying only; downloading is
 * `packDownload.ts`. Kept small because the storage dialog, which the navbar imports, lists and
 * removes packs through it.
 *
 * Reading never creates the database or the cache: a browser that has never downloaded a pack keeps
 * neither.
 */
import { withBase } from '@/lib/dataUrl'
import {
  orphanEntries,
  packFilePath,
  packGaps,
  tilesToDelete,
  validWebPackRecord,
  WEB_PACK_CACHE,
  WEB_PACK_DATABASE,
  WEB_PACK_STORE,
  type WebPackRecord,
} from '../webPacks'

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('The pack list could not be read.'))
  })

async function databasePresent() {
  if (typeof indexedDB === 'undefined') return false
  // Opening a database creates it: ask first where the browser can say.
  if (typeof indexedDB.databases !== 'function') return true
  try {
    return (await indexedDB.databases()).some((d) => d.name === WEB_PACK_DATABASE)
  } catch {
    return true
  }
}

async function openDatabase(create: boolean): Promise<IDBDatabase | null> {
  if (!create && !(await databasePresent())) return null
  const open = indexedDB.open(WEB_PACK_DATABASE, 1)
  open.onupgradeneeded = () => {
    if (!open.result.objectStoreNames.contains(WEB_PACK_STORE))
      open.result.createObjectStore(WEB_PACK_STORE, { keyPath: 'pack.id' })
  }
  return request(open)
}

async function withStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  const db = await openDatabase(mode === 'readwrite')
  if (!db) return undefined
  try {
    const tx = db.transaction(WEB_PACK_STORE, mode)
    const result = await request(work(tx.objectStore(WEB_PACK_STORE)))
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('The pack list could not be saved.'))
    })
    return result
  } finally {
    db.close()
  }
}

/** Every pack in this browser, newest first; a record that does not read back whole is left out. */
export async function readPacks(): Promise<WebPackRecord[]> {
  const all = (await withStore('readonly', (store) => store.getAll())) ?? []
  return all.filter(validWebPackRecord).sort((a, b) => b.pack.createdAt.localeCompare(a.pack.createdAt))
}

/** Writes a record, creating it: only for a new pack. A download's own saves go through `updatePack`. */
export async function writePack(record: WebPackRecord): Promise<void> {
  await withStore('readwrite', (store) => store.put(record))
}

/** A download's save found its pack removed (the storage dialog, another tab): it stops and writes nothing more. */
export class PackRemovedError extends Error {
  constructor() {
    super('This offline area was removed.')
    this.name = 'PackRemovedError'
  }
}

/**
 * Saves a record only while the pack is still there, in one transaction, so a download never puts back a pack
 * removed while it ran. Throws `PackRemovedError` when it is gone.
 */
export async function updatePack(record: WebPackRecord): Promise<void> {
  const present = await withStore('readwrite', (store) => {
    const read = store.getKey(record.pack.id)
    read.addEventListener('success', () => {
      if (read.result !== undefined) store.put(record)
    })
    return read
  })
  if (present === undefined) throw new PackRemovedError()
}

async function deleteRecord(id: string) {
  await withStore('readwrite', (store) => store.delete(id))
}

/** Told when packs are removed or cleared elsewhere (the storage dialog, another tab), so open lists read again. */
export const PACKS_CHANNEL = 'pgmaps-offline-packs'

export function announcePacksChanged() {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(PACKS_CHANNEL)
  channel.postMessage('changed')
  channel.close()
}

/** The pack cache, opened only if it is there (or to write). */
export async function packCache(create = false): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null
  if (!create && !(await caches.has(WEB_PACK_CACHE))) return null
  return caches.open(WEB_PACK_CACHE)
}

/** The absolute address a pack's file is kept under. */
export function packFileUrl(id: string, file: string) {
  return new URL(withBase(packFilePath(id, file)), globalThis.location?.href ?? 'http://localhost/').href
}

async function cacheKeys(cache: Cache) {
  return (await cache.keys()).map((r) => ({ url: r.url, pathname: new URL(r.url).pathname }))
}

/**
 * Removes a pack: its record first (from then on it is gone), then its files and every tile no other
 * pack names. A stop between the two leaves entries the next `tidyPacks` removes.
 */
export async function removePack(id: string): Promise<void> {
  const records = await readPacks()
  const record = records.find((r) => r.pack.id === id)
  await deleteRecord(id)
  const cache = await packCache()
  if (cache && record) {
    const rest = records.filter((r) => r.pack.id !== id)
    for (const url of tilesToDelete(record.tiles, rest)) await cache.delete(url)
    const folder = `/__packs/${encodeURIComponent(id)}/`
    for (const key of await cacheKeys(cache)) if (key.pathname.includes(folder)) await cache.delete(key.url)
  }
  announcePacksChanged()
}

/**
 * Deletes what no pack names (`orphanEntries`). Call only while this page runs no download; another tab's
 * refresh is safe while its mark is fresh.
 */
export async function tidyPacks(records: readonly WebPackRecord[], now = new Date()): Promise<number> {
  const cache = await packCache()
  if (!cache) return 0
  const orphans = orphanEntries(await cacheKeys(cache), records, now)
  for (const url of orphans) await cache.delete(url)
  return orphans.length
}

/** What each ready pack is missing from the cache, by pack id. */
export async function packHealth(records: readonly WebPackRecord[]) {
  const cache = await packCache()
  const held = new Set(cache ? (await cache.keys()).map((r) => r.url) : [])
  const gaps: Record<string, ReturnType<typeof packGaps>> = {}
  for (const record of records)
    if (record.state === 'ready')
      gaps[record.pack.id] = packGaps(record, held, (file) => held.has(packFileUrl(record.pack.id, file)))
  return gaps
}

/** A snapshot file's JSON, or null when it is not held. */
export async function readPackFile(id: string, file: string): Promise<unknown> {
  const cache = await packCache()
  const response = await cache?.match(packFileUrl(id, file))
  return response ? response.json() : null
}
