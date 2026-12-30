/**
 * Puts a backup's records back beside the ones a library holds now (`docs/library-and-sharing.md`,
 * **Backups**). Nothing here is removed: a record missing or deleted here comes back, and of two copies of
 * one record the later edit is kept. Pure.
 */
import { contentHash } from './hash'
import {
  asRecord,
  readFolder,
  readItem,
  readList,
  type LibraryFolder,
  type LibraryItem,
  type LibraryList,
  type LibraryRecordBase,
  type LibraryRecords,
} from './model'

/** A backup's records, each checked; one that cannot be read is left out. */
export function readLibraryRecords(value: unknown): LibraryRecords {
  const record = asRecord(value)
  const all = <T>(list: unknown, read: (value: unknown) => T | null) =>
    (Array.isArray(list) ? list : []).flatMap((entry) => read(entry) ?? [])
  return {
    items: all<LibraryItem>(record?.items, (entry) => readItem(entry, contentHash)),
    folders: all<LibraryFolder>(record?.folders, readFolder),
    lists: all<LibraryList>(record?.lists, readList),
  }
}

function changed<T extends LibraryRecordBase>(here: readonly T[], backup: readonly T[], now: string): T[] {
  const known = new Map(here.map((record) => [record.id, record]))
  return backup.flatMap((record) => {
    if (record.deleted) return []
    const mine = known.get(record.id)
    if (!mine) return [record]
    // Deleted here since: the person asked for the backup, so it returns, as an edit newer than the deletion.
    if (mine.deleted) return [{ ...record, updatedAt: now, revision: Math.max(mine.revision, record.revision) + 1 }]
    return record.updatedAt > mine.updatedAt ? [record] : []
  })
}

export function restoreRecords(here: LibraryRecords, backup: LibraryRecords, now: string): LibraryRecords {
  return {
    items: changed(here.items, backup.items, now),
    folders: changed(here.folders, backup.folders, now),
    lists: changed(here.lists, backup.lists, now),
  }
}
