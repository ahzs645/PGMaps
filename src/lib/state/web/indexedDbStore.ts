/**
 * `LocalStore` over IndexedDB (`docs/state-atoms.md`, **Services**). Web only.
 *
 * A place opens the tool's own database at the tool's own version, so a record written here is the
 * record the tool's code read before. A database `STORE_CATALOGUE` does not list is refused: every
 * database the app opens is listed there with its role (AGENTS.md, **Offline and caching**), and the
 * catalogue's source scan cannot see a name passed in a variable.
 */
import * as Effect from 'effect/Effect'
import { STORE_CATALOGUE } from '@/lib/storage/siteStorage'
import { StoreFailure, type KeptRecords, type StorePlace } from '../services'

const catalogued = (database: string) =>
  STORE_CATALOGUE.some((entry) => entry.databases?.some((d) => d.name === database))

const failure = (what: string, error: unknown) =>
  new StoreFailure({
    message: `${what}: ${error instanceof Error ? error.message : 'this browser refused the database.'}`,
  })

function request<A>(make: () => IDBRequest<A>): Promise<A> {
  return new Promise((resolve, reject) => {
    const r = make()
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? Error('The request failed.'))
  })
}

/** The IndexedDB factory a store opens through (the browser's, or `fake-indexeddb` in a test). */
export function indexedDbStore(factory: () => IDBFactory = () => globalThis.indexedDB): {
  open: (place: StorePlace) => KeptRecords
} {
  const opened = new Map<string, Promise<IDBDatabase>>()
  const database = (place: StorePlace): Promise<IDBDatabase> => {
    const name = `${place.database}@${place.version}`
    let db = opened.get(name)
    if (!db) {
      db = new Promise<IDBDatabase>((resolve, reject) => {
        const open = factory().open(place.database, place.version)
        open.onupgradeneeded = () => {
          for (const store of place.stores)
            if (!open.result.objectStoreNames.contains(store)) open.result.createObjectStore(store)
        }
        open.onsuccess = () => {
          const result = open.result
          // Another tab moving the database on closes this one; the next read opens it again.
          result.onversionchange = () => {
            result.close()
            opened.delete(name)
          }
          resolve(result)
        }
        open.onerror = () => reject(open.error ?? Error('The database could not be opened.'))
        open.onblocked = () => reject(Error('Another tab holds the database open at an older version.'))
      })
      db.catch(() => opened.delete(name))
      opened.set(name, db)
    }
    return db
  }

  return {
    open: (place) => {
      const uncatalogued = !catalogued(place.database)
      const run = <A>(what: string, mode: IDBTransactionMode, make: (store: IDBObjectStore) => IDBRequest<A>) =>
        Effect.tryPromise({
          try: async () => {
            if (uncatalogued)
              throw Error(`${place.database} is not in STORE_CATALOGUE (src/lib/storage/siteStorage.ts)`)
            const db = await database(place)
            return request(() => make(db.transaction(place.store, mode).objectStore(place.store)))
          },
          catch: (error) => failure(what, error),
        })
      return {
        get: <A>(key: string) =>
          run('Reading a kept record', 'readonly', (s) => s.get(key) as IDBRequest<A | undefined>),
        set: (key, value) => Effect.asVoid(run('Keeping a record', 'readwrite', (s) => s.put(value, key))),
        remove: (key) => run('Removing a kept record', 'readwrite', (s) => s.delete(key)),
        keys: Effect.map(
          run('Listing kept records', 'readonly', (s) => s.getAllKeys()),
          (keys) => keys.map(String),
        ),
      }
    },
  }
}
