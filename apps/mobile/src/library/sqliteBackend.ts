/**
 * The library on the phone (docs/library-and-sharing.md): a LibraryBackend over its own SQLite
 * database, `field-saved-library.db`. Not `field-library.db`: that database's `PRAGMA user_version`
 * belongs to `openFieldStore` (persistence/fieldDatabase.ts), which refuses any version above 1 and
 * owns its one connection for the commit queue, so a second schema there would break both.
 *
 * Each record is kept as its JSON body beside the columns a query or a later sync needs (id,
 * updated_at, deleted, content_hash, folder_id, share_id); a list's order is `list_items`. Rows are
 * read back through the model's checks (`readItem`, `readFolder`, `readList`), never trusted.
 */
import { contentHash } from '@/lib/library/hash'
import {
  readFolder,
  readItem,
  readList,
  type LibraryFolder,
  type LibraryItem,
  type LibraryList,
  type LibraryRecords,
} from '@/lib/library/model'
import type { LibraryBackend, LibraryChange } from '@/lib/library/store'

export const LIBRARY_DATABASE_NAME = 'field-saved-library.db'

type Arg = string | number | null

/** What the backend needs of a connection; expo-sqlite's database and Node's `node:sqlite` both give it. */
export interface LibraryDatabase {
  execAsync(sql: string): Promise<void>
  runAsync(sql: string, ...args: Arg[]): Promise<unknown>
  getAllAsync<T>(sql: string, ...args: Arg[]): Promise<T[]>
  getFirstAsync<T>(sql: string): Promise<T | null>
}

/** One step a schema version; step `i` takes the database from version `i` to `i + 1`. */
export const LIBRARY_MIGRATIONS: readonly string[] = [
  `CREATE TABLE folders (id TEXT PRIMARY KEY, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL);
   CREATE TABLE items (id TEXT PRIMARY KEY, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
     content_hash TEXT NOT NULL, folder_id TEXT, body TEXT NOT NULL);
   CREATE INDEX items_content_hash ON items (content_hash);
   CREATE INDEX items_folder ON items (folder_id);
   CREATE TABLE lists (id TEXT PRIMARY KEY, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
     folder_id TEXT, share_id TEXT, body TEXT NOT NULL);
   CREATE INDEX lists_share ON lists (share_id);
   CREATE TABLE list_items (list_id TEXT NOT NULL, position INTEGER NOT NULL, item_id TEXT NOT NULL,
     PRIMARY KEY (list_id, position));`,
]
export const LIBRARY_SCHEMA_VERSION = LIBRARY_MIGRATIONS.length

async function transaction<T>(db: LibraryDatabase, run: () => Promise<T>) {
  await db.execAsync('BEGIN IMMEDIATE')
  try {
    const result = await run()
    await db.execAsync('COMMIT')
    return result
  } catch (error) {
    await db.execAsync('ROLLBACK').catch(() => {})
    throw error
  }
}

/** Brings the schema up to `LIBRARY_SCHEMA_VERSION` in one transaction; refuses a newer one. */
export async function migrateLibrary(db: LibraryDatabase) {
  await db.execAsync('PRAGMA busy_timeout = 5000')
  await transaction(db, async () => {
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')
    const version = row?.user_version ?? 0
    if (version > LIBRARY_SCHEMA_VERSION) throw Error('Update PGMaps Field to open your library.')
    for (let v = version; v < LIBRARY_SCHEMA_VERSION; v++) await db.execAsync(LIBRARY_MIGRATIONS[v])
    if (version !== LIBRARY_SCHEMA_VERSION) await db.execAsync(`PRAGMA user_version = ${LIBRARY_SCHEMA_VERSION}`)
  })
}

const flag = (deleted: boolean | undefined) => (deleted ? 1 : 0)

/** A list's body without its order, which `list_items` holds. */
export function listBody(list: LibraryList): string {
  return JSON.stringify({ ...list, itemIds: undefined })
}

/** Records from rows, each checked; a row that fails its check is left out. */
export function recordsFromRows(rows: {
  items: { body: string }[]
  folders: { body: string }[]
  lists: { body: string }[]
  order: { list_id: string; item_id: string }[]
}): LibraryRecords {
  const parse = (body: string): unknown => {
    try {
      return JSON.parse(body)
    } catch {
      return null
    }
  }
  const order = new Map<string, string[]>()
  for (const { list_id, item_id } of rows.order) order.set(list_id, [...(order.get(list_id) ?? []), item_id])
  return {
    items: rows.items.map((r) => readItem(parse(r.body), contentHash)).filter((r): r is LibraryItem => !!r),
    folders: rows.folders.map((r) => readFolder(parse(r.body))).filter((r): r is LibraryFolder => !!r),
    lists: rows.lists
      .map((r) => {
        const body = parse(r.body) as Record<string, unknown> | null
        return body && readList({ ...body, itemIds: order.get(String(body.id)) ?? [] })
      })
      .filter((r): r is LibraryList => !!r),
  }
}

export function sqliteBackend(open: () => Promise<LibraryDatabase>): LibraryBackend {
  let ready: Promise<LibraryDatabase> | null = null
  const connection = () =>
    (ready ??= open().then(async (db) => {
      await migrateLibrary(db)
      return db
    })).catch((error) => {
      ready = null
      throw error
    })
  return {
    async load() {
      const db = await connection()
      const [items, folders, lists, order] = await Promise.all([
        db.getAllAsync<{ body: string }>('SELECT body FROM items'),
        db.getAllAsync<{ body: string }>('SELECT body FROM folders'),
        db.getAllAsync<{ body: string }>('SELECT body FROM lists'),
        db.getAllAsync<{ list_id: string; item_id: string }>(
          'SELECT list_id, item_id FROM list_items ORDER BY list_id, position',
        ),
      ])
      return recordsFromRows({ items, folders, lists, order })
    },
    async write(change: LibraryChange) {
      const db = await connection()
      await transaction(db, async () => {
        for (const f of change.folders ?? [])
          await db.runAsync(
            'INSERT OR REPLACE INTO folders (id, updated_at, deleted, body) VALUES (?, ?, ?, ?)',
            f.id,
            f.updatedAt,
            flag(f.deleted),
            JSON.stringify(f),
          )
        for (const i of change.items ?? [])
          await db.runAsync(
            'INSERT OR REPLACE INTO items (id, updated_at, deleted, content_hash, folder_id, body) VALUES (?, ?, ?, ?, ?, ?)',
            i.id,
            i.updatedAt,
            flag(i.deleted),
            i.contentHash,
            i.folderId,
            JSON.stringify(i),
          )
        for (const l of change.lists ?? []) {
          await db.runAsync(
            'INSERT OR REPLACE INTO lists (id, updated_at, deleted, folder_id, share_id, body) VALUES (?, ?, ?, ?, ?, ?)',
            l.id,
            l.updatedAt,
            flag(l.deleted),
            l.folderId,
            l.shareId ?? null,
            listBody(l),
          )
          await db.runAsync('DELETE FROM list_items WHERE list_id = ?', l.id)
          for (const [position, itemId] of l.itemIds.entries())
            await db.runAsync(
              'INSERT INTO list_items (list_id, position, item_id) VALUES (?, ?, ?)',
              l.id,
              position,
              itemId,
            )
        }
      })
    },
  }
}
