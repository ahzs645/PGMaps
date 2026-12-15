import { miniMapDirectory, type MiniAppManifest, type MiniAppSource } from '@/lib/mapApps/miniApp'
import { miniMapSearchText } from '@/lib/mapApps/miniMapPresentation'
import Dexie, { liveQuery, type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'

export type SavedMiniMap = {
  key: number
  title: string
  size: number
  search?: string
  packageId?: string
  revision?: number
  generation?: number
}
// Built-ins use the local route, imports use a browser-assigned number.
// Never treat a stored string as a link. Home resolves it against its catalogue.
export type MapChoice = string | number

// Preserve the original database and keys. The home and search lists never
// read archives. A package cannot overwrite another by claiming the same id.
export const db = new Dexie('pgmaps-mini-apps-v1') as Dexie & {
  summaries: Table<SavedMiniMap, number, Omit<SavedMiniMap, 'key'>>
  archives: Table<Blob, number>
  preferences: Table<MapChoice, 'default'>
}
db.version(1).stores({ summaries: '++key', archives: '' })
db.version(2).stores({ preferences: '' })

export const library = liveQuery(async () => {
  const [maps, preferred] = await Promise.all([db.summaries.reverse().toArray(), db.preferences.get('default')])
  return { maps, preferred }
})

export async function chooseDefault(choice: MapChoice | undefined) {
  await db.transaction('rw', db.summaries, db.preferences, async () => {
    if (choice === undefined) return db.preferences.delete('default')
    if (typeof choice === 'number' && !(await db.summaries.get(choice))) throw Error('Missing mini map.')
    await db.preferences.put(choice, 'default')
  })
}

export function removeMap(key: number) {
  return db.transaction('rw', db.summaries, db.archives, db.preferences, async () => {
    if ((await db.preferences.get('default')) === key) await db.preferences.delete('default')
    await db.archives.delete(key)
    await db.summaries.delete(key)
  })
}

export function blobSource(blob: Blob, signal: AbortSignal): MiniAppSource {
  return {
    size: blob.size,
    read: async (start, count) => {
      signal.throwIfAborted()
      return new Uint8Array(await blob.slice(start, start + count).arrayBuffer())
    },
  }
}

export async function matchingCopies(id: string, signal: AbortSignal) {
  // Legacy rows have no package ID. Inspect just their directory and manifest
  // on manual import, never when listing saved maps or launching the app.
  const rows = await db.summaries.reverse().toArray()
  const copies = []
  for (const row of rows) {
    if (row.packageId && row.packageId !== id) continue
    signal.throwIfAborted()
    const zip = await db.archives.get(row.key)
    if (!zip) continue
    try {
      const { manifest, map, index } = await miniMapDirectory(blobSource(zip, signal))
      if (manifest.id === id)
        copies.push({
          key: row.key,
          generation: row.generation ?? 0,
          manifest,
          tiles: zip.slice(map.start, map.end),
          index: index && zip.slice(index.start, index.end),
        })
    } catch {
      // A corrupt saved manifest is never a replacement target.
      signal.throwIfAborted()
    }
  }
  return copies
}

export function saveMap(
  manifest: MiniAppManifest,
  zip: Blob,
  signal: AbortSignal,
  previous?: { key: number; generation: number },
) {
  keepStoragePersistent()
  return db.transaction('rw', db.summaries, db.archives, async () => {
    const summary = {
      title: manifest.title,
      search: miniMapSearchText(manifest),
      size: zip.size,
      packageId: manifest.id,
      revision: manifest.revision,
      generation: (previous?.generation ?? 0) + 1,
    }
    let key: number
    if (previous) {
      key = previous.key
      const current = await db.summaries.get(key)
      if (
        !current ||
        (current.generation ?? 0) !== previous.generation ||
        (current.packageId && current.packageId !== manifest.id)
      )
        throw Error('Saved map changed. Import again.')
      await db.summaries.update(key, summary)
    } else {
      key = await db.summaries.add(summary)
    }
    await db.archives.put(zip, key)
    signal.throwIfAborted()
    return key
  })
}
