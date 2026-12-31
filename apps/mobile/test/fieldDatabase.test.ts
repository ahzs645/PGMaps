import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openFieldStore, type FieldDatabase } from '../src/persistence/fieldDatabase'
import { EMPTY_STATE } from '../src/storage/state'

function fixture() {
  const sqlite = new DatabaseSync(':memory:')
  const db: FieldDatabase = {
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
    getFirstAsync: async <T>(sql: string) => (sqlite.prepare(sql).get() as T | undefined) ?? null,
  }
  const legacy = vi.fn(async () => JSON.stringify(EMPTY_STATE))
  return { sqlite, db, legacy, open: () => openFieldStore(db, legacy) }
}

const record = (title: string) => ({
  ...EMPTY_STATE,
  saved: [{ title, mode: 'food' as const, camera: { lng: -122, lat: 53, z: 10 } }],
})
describe('SQLite field library', () => {
  let f: ReturnType<typeof fixture>
  afterEach(() => f.sqlite.close())
  it('imports once, rejects stale writers and keeps only two saves', async () => {
    f = fixture()
    f.legacy.mockResolvedValue(JSON.stringify(record('old')))
    const a = await f.open()
    expect(a.state).toEqual(record('old'))
    const stale = await f.open()
    await a.save(record('second'))
    await expect(stale.save(EMPTY_STATE)).rejects.toThrow(/reopen/i)
    await a.save(record('last'))
    expect((await f.open()).state).toEqual(record('last'))
    expect(f.legacy).toHaveBeenCalledTimes(1)
    expect(f.sqlite.prepare('SELECT revision FROM snapshots').all()).toHaveLength(2)
  })
  it('rolls back a failed migration and refuses newer schemas', async () => {
    f = fixture()
    f.legacy.mockResolvedValueOnce('{')
    await expect(f.open()).rejects.toThrow()
    expect((await f.open()).state).toEqual(EMPTY_STATE)
    f.sqlite.exec('PRAGMA user_version = 2')
    await expect(f.open()).rejects.toThrow(/Update PGMaps/)
  })
  it('recovers the last readable revision and quarantines the corrupt data', async () => {
    f = fixture()
    const store = await f.open()
    await store.save(record('recover'))
    await store.save(record('broken'))
    f.sqlite.exec("UPDATE snapshots SET body = '{' WHERE revision = 3")
    const recovered = await f.open()
    expect(recovered.notice).toMatch(/Recovered/)
    expect(recovered.state).toEqual(record('recover'))
    await recovered.save(record('edited'))
    expect((await f.open()).state).toEqual(record('edited'))
    expect(f.sqlite.prepare('SELECT body FROM unreadable').get()).toEqual({ body: '{' })
  })
  it('never replaces a future field document with the previous one', async () => {
    f = fixture()
    const store = await f.open()
    await store.save(record('new'))
    f.sqlite
      .prepare('UPDATE snapshots SET body = ? WHERE revision = 2')
      .run(JSON.stringify({ ...EMPTY_STATE, version: 2 }))
    await expect(f.open()).rejects.toThrow(/version/)
    expect(f.sqlite.prepare('SELECT max(revision) AS revision FROM snapshots').get()).toEqual({ revision: 2 })
  })
  it('rolls back the insert when pruning fails and allows retry', async () => {
    f = fixture()
    const store = await f.open()
    await store.save(record('good'))
    f.sqlite.exec("CREATE TRIGGER fail BEFORE DELETE ON snapshots BEGIN SELECT RAISE(ABORT,'full'); END")
    await expect(store.save(record('failed'))).rejects.toThrow('full')
    expect((await f.open()).state).toEqual(record('good'))
    f.sqlite.exec('DROP TRIGGER fail')
    await store.save(record('retry'))
    expect((await f.open()).state).toEqual(record('retry'))
  })
})
