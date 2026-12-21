/**
 * The person's own large GeoTIFFs kept in this browser (`ownDem.ts`), so a terrain read from a window
 * of one can be read further when a road runs past it. Each file is stored as a `Blob` in its own
 * IndexedDB database under its fingerprint: the browser keeps a stored `Blob` on disk and a read hands
 * back a `Blob` whose slices are read on demand, so a 1 GB file is never held in memory. The project
 * names its file (`TerrainMetadata.ownDem`) and embeds only the window, so it still opens without it.
 *
 * Files no saved project names are removed when a project is deleted (`pruneOwnDems`), except those
 * stored within `OWN_DEM_PRUNE_GRACE_MS`, whose project may not be saved yet. Browser-only.
 *
 * A desktop build would keep the file's path instead of a copy: everything else reads it through
 * `readKeptOwnDem`, which is the one place that would change.
 */
import { ownDemFingerprint, type OwnDemRef } from './ownDem'

const DATABASE = 'pgmaps-forestry-roads-dems-v1'
const STORE = 'files'
/** A file stored this recently is kept by pruning: its project may not have been saved yet. */
export const OWN_DEM_PRUNE_GRACE_MS = 24 * 60 * 60 * 1000

interface Kept {
  file: Blob
  name: string
  size: number
  lastModified: number
  storedAt: number
}

function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      let transaction: IDBTransaction, result: () => T
      try {
        transaction = db.transaction(STORE, mode)
        result = work(transaction.objectStore(STORE))
      } catch (error) {
        db.close()
        reject(error)
        return
      }
      transaction.oncomplete = () => {
        db.close()
        resolve(result())
      }
      const failed = () => {
        db.close()
        reject(transaction.error ?? Error('The browser did not keep the terrain file.'))
      }
      transaction.onerror = failed
      transaction.onabort = failed
    }
  })
}

/** Whether this browser holds the file a reference names (by key and size, without reading it). */
export async function hasKeptOwnDem(ref: Pick<OwnDemRef, 'fingerprint' | 'size'>): Promise<boolean> {
  try {
    const kept = await withStore('readonly', (store) => {
      const request = store.get(ref.fingerprint)
      return () => request.result as Kept | undefined
    })
    return kept?.size === ref.size
  } catch {
    return false
  }
}

/**
 * Keeps the file under its fingerprint, unless it is kept already. Throws when the browser refuses
 * (storage full, private window); the terrain read stands either way.
 */
export async function keepOwnDem(
  ref: Pick<OwnDemRef, 'fingerprint' | 'size'>,
  file: Blob & { name: string; lastModified?: number },
) {
  if (await hasKeptOwnDem(ref)) return
  const kept: Kept = {
    file,
    name: file.name,
    size: file.size,
    lastModified: file.lastModified ?? 0,
    storedAt: Date.now(),
  }
  await withStore('readwrite', (store) => {
    store.put(kept, ref.fingerprint)
    return () => undefined
  })
}

/** The file a reference names, or null when this browser does not hold it or holds other bytes. */
export async function readKeptOwnDem(ref: Pick<OwnDemRef, 'fingerprint' | 'size' | 'name' | 'lastModified'>) {
  let kept: Kept | undefined
  try {
    kept = await withStore('readonly', (store) => {
      const request = store.get(ref.fingerprint)
      return () => request.result as Kept | undefined
    })
  } catch {
    return null
  }
  if (!kept || kept.file.size !== ref.size || (await ownDemFingerprint(kept.file)) !== ref.fingerprint) return null
  return Object.assign(kept.file.slice(0, kept.file.size), { name: ref.name, lastModified: ref.lastModified })
}

/** Whether a file chosen again is the one a reference names: its size and fingerprint. */
export const isOwnDemFile = async (ref: Pick<OwnDemRef, 'fingerprint' | 'size'>, file: Blob) =>
  file.size === ref.size && (await ownDemFingerprint(file)) === ref.fingerprint

/** Removes kept files none of `referenced` (fingerprints) names, past the grace period. Returns how many. */
export async function pruneOwnDems(referenced: Iterable<string>, now = Date.now()): Promise<number> {
  const keep = new Set(referenced)
  const stale = await withStore('readonly', (store) => {
    const found: string[] = []
    const cursor = store.openCursor()
    cursor.onsuccess = () => {
      const at = cursor.result
      if (!at) return
      const kept = at.value as Kept
      if (typeof at.key === 'string' && !keep.has(at.key) && now - (kept.storedAt ?? 0) > OWN_DEM_PRUNE_GRACE_MS)
        found.push(at.key)
      at.continue()
    }
    return () => found
  })
  if (!stale.length) return 0
  await withStore('readwrite', (store) => {
    for (const key of stale) store.delete(key)
    return () => undefined
  })
  return stale.length
}
