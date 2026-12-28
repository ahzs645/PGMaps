import { inObjectStore } from '@/lib/storage/objectStore'
/**
 * The LiDAR files a person added to their maps, kept in this browser so they are there next time and
 * offline. A stored `Blob` stays on disk and is read a slice at a time. Browser-only.
 */
const PLACE = { database: 'pgmaps-ground-files-v1', store: 'files', keyPath: 'key' }

export interface KeptFile {
  key: string
  name: string
  file: Blob
}

export const keptFiles = () => inObjectStore<KeptFile[]>(PLACE, 'readonly', (store) => store.getAll())
export const keepFile = (file: KeptFile) => inObjectStore(PLACE, 'readwrite', (store) => store.put(file))
export const dropFile = (key: string) => inObjectStore(PLACE, 'readwrite', (store) => store.delete(key))
