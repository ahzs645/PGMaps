/**
 * The LiDAR files a person added to their maps, kept in this browser so they are there next time and
 * offline. A stored `Blob` stays on disk and is read a slice at a time. Browser-only.
 */
const DATABASE = 'pgmaps-ground-files-v1'
const STORE = 'files'

export interface KeptFile {
  key: string
  name: string
  file: Blob
}

function inStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DATABASE, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'key' })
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

export const keptFiles = () => inStore<KeptFile[]>('readonly', (store) => store.getAll())
export const keepFile = (file: KeptFile) => inStore('readwrite', (store) => store.put(file))
export const dropFile = (key: string) => inStore('readwrite', (store) => store.delete(key))
