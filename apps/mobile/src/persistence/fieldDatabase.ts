import { StateVersionError, EMPTY_STATE, parseAppState, serializeAppState, type AppState } from '../storage/state'

// This connection is private to the commit queue. GPS tracking has its own database.
export interface FieldDatabase {
  execAsync(sql: string): Promise<void>
  runAsync(sql: string, ...args: (string | number)[]): Promise<unknown>
  getFirstAsync<T>(sql: string): Promise<T | null>
}

export const databaseVersion = 1
type Snapshot = { revision: number; body: string }

async function transaction<T>(db: FieldDatabase, run: () => Promise<T>) {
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

export async function openFieldStore(db: FieldDatabase, legacy: () => Promise<string | null>) {
  await db.execAsync('PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON')
  const loaded = await transaction(db, async () => {
    const schema = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')
    if (!schema || schema.user_version > databaseVersion) throw Error('Update PGMaps to open this database.')
    if (schema.user_version === 0) {
      // Never replace an unreadable library with an empty one. SQLite rolls the entire
      // migration back on failure, and the original file stays available for recovery.
      const original = await legacy()
      const body = original ?? serializeAppState(EMPTY_STATE)
      const state = parseAppState(body)
      await db.execAsync('CREATE TABLE snapshots (revision INTEGER PRIMARY KEY, body TEXT NOT NULL)')
      await db.runAsync('INSERT INTO snapshots VALUES (1, ?)', body)
      await db.execAsync('PRAGMA user_version = 1')
      return {
        state,
        revision: 1,
        notice: original === null ? undefined : 'Field library moved to SQLite. Original file retained.',
      }
    }
    const latest = await db.getFirstAsync<Snapshot>('SELECT * FROM snapshots ORDER BY revision DESC LIMIT 1')
    if (!latest) throw Error('No field library found. The database has been left intact.')
    try {
      return { state: parseAppState(latest.body), revision: latest.revision, notice: undefined }
    } catch (error) {
      // An older binary must never roll back data written in a newer format.
      if (error instanceof StateVersionError) throw error
      const older = await db.getFirstAsync<Snapshot>('SELECT * FROM snapshots ORDER BY revision DESC LIMIT 1 OFFSET 1')
      if (!older) throw error
      const state = parseAppState(older.body)
      await db.execAsync('CREATE TABLE IF NOT EXISTS unreadable (revision INTEGER, body TEXT)')
      await db.runAsync('INSERT INTO unreadable SELECT * FROM snapshots WHERE revision = ?', latest.revision)
      await db.runAsync('DELETE FROM snapshots WHERE revision = ?', latest.revision)
      return {
        state,
        revision: older.revision,
        recovered: true,
        notice:
          'Recovered the previous save. Check your last edit and attached files. The unreadable record was kept separately.',
      }
    }
  })
  let revision = loaded.revision
  const save = async (next: AppState) => {
    const body = serializeAppState(next)
    parseAppState(body)
    await transaction(db, async () => {
      const head = await db.getFirstAsync<{ revision: number }>('SELECT max(revision) AS revision FROM snapshots')
      if (head?.revision !== revision) throw Error('This library has changed. Reopen PGMaps before saving.')
      await db.runAsync('INSERT INTO snapshots VALUES (?, ?)', revision + 1, body)
      await db.runAsync('DELETE FROM snapshots WHERE revision < ?', revision)
    })
    revision++
  }
  return { state: loaded.state, notice: loaded.notice, recovered: !!loaded.recovered, save }
}
