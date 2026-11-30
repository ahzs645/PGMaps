import Dexie, { type Table } from 'dexie'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { parseReviewFile, type ReviewFile } from './reviewFile'

/**
 * The review open in this browser (`pgmaps-legal-review`, `work` in the storage catalogue). One row, `current`, read
 * back through `parseReviewFile` with its notes.
 */
const db = new Dexie('pgmaps-legal-review') as Dexie & { files: Table<unknown, string> }
db.version(1).stores({ files: '' })

export async function loadStoredReview(): Promise<{ file: ReviewFile; notes: string[] } | null> {
  const raw = await db.files.get('current')
  return raw === undefined ? null : parseReviewFile(raw)
}

export async function storeReview(file: ReviewFile) {
  keepStoragePersistent()
  await db.files.put(file, 'current')
}
