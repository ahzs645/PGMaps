import type { MiniAppManifest } from '@/lib/mapApps/miniApp'
import { miniMapSearchText } from '@/lib/mapApps/miniMapPresentation'
import Dexie, { liveQuery, type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'

export type SavedMiniMap = { key: number; title: string; size: number; search?: string }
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

export function saveMap(manifest: MiniAppManifest, zip: Blob, signal: AbortSignal) {
  keepStoragePersistent()
  return db.transaction('rw', db.summaries, db.archives, async () => {
    const key = await db.summaries.add({ title: manifest.title, search: miniMapSearchText(manifest), size: zip.size })
    await db.archives.add(zip, key)
    signal.throwIfAborted()
    return key
  })
}
