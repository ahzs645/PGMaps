import { keepStoragePersistent } from '@/lib/offline/persistentStorage'

/** The opened package, kept in this browser so the page opens with it next time. Browser-only. */
const DATABASE = 'pgmaps-drillholes-v1'
const STORE = 'package'
const KEY = 'current'

function inStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DATABASE, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const transaction = db.transaction(STORE, mode)
      const request = work(transaction.objectStore(STORE))
      const end = (settle: () => void) => () => {
        db.close()
        settle()
      }
      transaction.oncomplete = end(() => resolve(request.result))
      transaction.onerror = transaction.onabort = end(() => reject(transaction.error))
    }
  })
}

export async function keptPackage(): Promise<Uint8Array | null> {
  const kept = await inStore<Blob | undefined>('readonly', (store) => store.get(KEY))
  return kept ? new Uint8Array(await kept.arrayBuffer()) : null
}

export async function keepPackage(bytes: Uint8Array): Promise<void> {
  await inStore('readwrite', (store) => store.put(new Blob([bytes as BlobPart]), KEY))
  keepStoragePersistent()
}

export const dropPackage = () => inStore('readwrite', (store) => store.delete(KEY))
