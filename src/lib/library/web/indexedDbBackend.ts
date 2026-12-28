/**
 * The library in this browser: one IndexedDB database (`LIBRARY_DATABASE`, a `work` entry in
 * STORE_CATALOGUE), records keyed by id, tombstones kept. Other tabs hear of a write through a
 * BroadcastChannel. The first write asks the browser to keep storage (`keepStoragePersistent`).
 */
import Dexie, { type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { removeTrailMaps } from '@/lib/trips/web/tripStore'
import { contentHash } from '../hash'
import { readFolder, readItem, readList, type LibraryFolder, type LibraryItem, type LibraryList } from '../model'
import { createLibraryStore, type LibraryBackend, type LibraryStore } from '../store'

export const LIBRARY_DATABASE = 'pgmaps-library-v1'
const CHANNEL = 'pgmaps-library'

type LibraryDexie = Dexie & {
  items: Table<LibraryItem, string>
  folders: Table<LibraryFolder, string>
  lists: Table<LibraryList, string>
}

function openDatabase(): LibraryDexie {
  const db = new Dexie(LIBRARY_DATABASE) as LibraryDexie
  db.version(1).stores({ items: 'id, contentHash, folderId, updatedAt', folders: 'id', lists: 'id, shareId' })
  return db
}

export function indexedDbBackend(): LibraryBackend {
  const db = openDatabase()
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null
  return {
    async load() {
      const [items, folders, lists] = await db.transaction('r', db.items, db.folders, db.lists, () =>
        Promise.all([db.items.toArray(), db.folders.toArray(), db.lists.toArray()]),
      )
      // Rows are read back through the model's checks, never trusted as typed.
      return {
        items: items.map((row) => readItem(row, contentHash)).filter((r): r is LibraryItem => !!r),
        folders: folders.map(readFolder).filter((r): r is LibraryFolder => !!r),
        lists: lists.map(readList).filter((r): r is LibraryList => !!r),
      }
    },
    async write(change) {
      await db.transaction('rw', db.items, db.folders, db.lists, async () => {
        if (change.items?.length) await db.items.bulkPut(change.items)
        if (change.folders?.length) await db.folders.bulkPut(change.folders)
        if (change.lists?.length) await db.lists.bulkPut(change.lists)
      })
      keepStoragePersistent()
      channel?.postMessage('changed')
      // A failed cache cleanup must not report the committed library write as failed.
      const deleted = change.items?.filter((i) => i.deleted && i.geometry?.type === 'LineString')
      if (deleted?.length) await removeTrailMaps(deleted.map((i) => i.id)).catch(() => {})
    },
    subscribe(listener) {
      if (!channel) return () => {}
      const onMessage = () => listener()
      channel.addEventListener('message', onMessage)
      return () => channel.removeEventListener('message', onMessage)
    },
  }
}

let shared: LibraryStore | null = null

/** The page's one library store, opened on first use. */
export function webLibrary(): LibraryStore {
  shared ??= createLibraryStore(indexedDbBackend(), {
    now: () => new Date().toISOString(),
    newId: () => crypto.randomUUID().replace(/-/g, '').slice(0, 20),
  })
  return shared
}
