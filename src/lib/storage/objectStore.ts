/**
 * One piece of work in a browser database that holds a single object store: opened, done in one transaction and
 * closed again. Resolves once the transaction is on disk, and rejects when the browser refuses it, including a full
 * disk (which aborts without an error event) and a value it cannot store (which throws before the transaction ends).
 * Browser-only.
 */
export interface ObjectStorePlace {
  database: string
  store: string
  /** Where a stored object holds its own key; left out, every `put` names its key. */
  keyPath?: string
  /** What to say when the browser gives no reason. */
  refused?: string
}

/** `work` answers with its request, or with a function that reads its answer once the transaction is over. */
export function inObjectStore<T>(
  { database, store, keyPath, refused = 'The browser did not keep this.' }: ObjectStorePlace,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T> | (() => T),
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(store, keyPath ? { keyPath } : undefined)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const end = (settle: () => void) => {
        db.close()
        settle()
      }
      try {
        const transaction = db.transaction(store, mode)
        const answer = work(transaction.objectStore(store))
        transaction.oncomplete = () => end(() => resolve(typeof answer === 'function' ? answer() : answer.result))
        transaction.onerror = transaction.onabort = () => end(() => reject(transaction.error ?? Error(refused)))
      } catch (error) {
        end(() => reject(error))
      }
    }
  })
}
