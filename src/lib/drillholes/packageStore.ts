import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { inObjectStore } from '@/lib/storage/objectStore'

/** The opened package, kept in this browser so the page opens with it next time. Browser-only. */
const PLACE = { database: 'pgmaps-drillholes-v1', store: 'package' }
const KEY = 'current'

export async function keptPackage(): Promise<Uint8Array | null> {
  const kept = await inObjectStore<Blob | undefined>(PLACE, 'readonly', (store) => store.get(KEY))
  return kept ? new Uint8Array(await kept.arrayBuffer()) : null
}

export async function keepPackage(bytes: Uint8Array): Promise<void> {
  await inObjectStore(PLACE, 'readwrite', (store) => store.put(new Blob([bytes as BlobPart]), KEY))
  keepStoragePersistent()
}

export const dropPackage = () => inObjectStore(PLACE, 'readwrite', (store) => store.delete(KEY))
