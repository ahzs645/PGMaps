// The phone's one library store, over its own SQLite database (sqliteBackend.ts).
import { openDatabaseAsync } from 'expo-sqlite'
import { randomUUID } from 'expo-crypto'
import { createLibraryStore, type LibraryStore } from '@/lib/library/store'
import { LIBRARY_DATABASE_NAME, sqliteBackend } from './sqliteBackend'

let store: LibraryStore | null = null

export function fieldLibrary(): LibraryStore {
  store ??= createLibraryStore(
    sqliteBackend(() => openDatabaseAsync(LIBRARY_DATABASE_NAME, { useNewConnection: true })),
    {
      now: () => new Date().toISOString(),
      newId: () => randomUUID().replace(/-/g, '').slice(0, 20),
    },
  )
  return store
}
