import * as Effect from 'effect/Effect'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { localDayOf } from '../localDay'
import { localDay } from './clock'
import { memoryStore } from './memoryStore'
import { toolRuntime } from './runtime'
import { DataFiles, dataFileStatus, GeoTiff, LocalFiles, LocalStore, type StorePlace } from './services'
import { settled, settledValue, testRegistry } from './testing'
import { AtomRegistry } from 'effect/reactivity'
import { indexedDbStore } from './web/indexedDbStore'

// A database STORE_CATALOGUE lists, so the web store opens it; the fake factory keeps it in memory.
const PLACE: StorePlace = {
  database: 'pgmaps.forestry-assessment-tools.v1',
  version: 1,
  store: 'notes',
  stores: ['notes'],
}

describe('services', () => {
  it('fixes the clock for a test, and reads the day in this device’s time zone', async () => {
    const day = toolRuntime.atom(localDay)
    const noon = new Date(2026, 6, 4, 12, 0, 0)
    expect(await settledValue(testRegistry({ now: noon }), day)).toBe('2026-07-04')
    expect(localDayOf(new Date(2026, 0, 9, 23, 59).getTime())).toBe('2026-01-09')
  })

  it('refuses every service in a registry nobody gave services', async () => {
    const read = toolRuntime.atom(Effect.flatMap(GeoTiff, (g) => g.open))
    const result = await settled(AtomRegistry.make(), read)
    expect(result._tag).toBe('Failure')
    await expect(settledValue(AtomRegistry.make(), read)).rejects.toThrow(/No GeoTIFF reader was given/)
  })

  it('gives a test the GeoTIFF reader it names, and none otherwise', async () => {
    const open = toolRuntime.atom(Effect.flatMap(GeoTiff, (g) => g.open))
    await expect(settledValue(testRegistry(), open)).rejects.toThrow(/gave no GeoTIFF reader/)
    const module = { fromArrayBuffer: () => null } as never
    expect(await settledValue(testRegistry({ geoTiff: async () => module }), open)).toBe(module)
  })

  it('refuses data files and chosen files with no services, and a test’s data files fail unless given', async () => {
    const json = toolRuntime.atom(
      Effect.flatMap(DataFiles, (files) => Effect.tryPromise(() => files.json<number>('/data/x.json'))),
    )
    const bytes = toolRuntime.atom(
      Effect.flatMap(LocalFiles, (files) => files.bytes(new Blob(['abc']), { start: 1, end: 3 })),
    )
    await expect(settledValue(AtomRegistry.make(), json)).rejects.toThrow()
    await expect(settledValue(AtomRegistry.make(), bytes)).rejects.toThrow(/No file reader was given/)
    await expect(settledValue(testRegistry(), json)).rejects.toThrow()
    expect(await settledValue(testRegistry({ dataFiles: { json: async () => 7 as never } }), json)).toBe(7)
    expect(new TextDecoder().decode(await settledValue(testRegistry(), bytes))).toBe('bc')
    expect(dataFileStatus(Object.assign(Error('Gone.'), { status: 404 }))).toBe(404)
    expect(dataFileStatus(Error('No status.'))).toBeUndefined()
  })

  it('keeps records in memory for one registry', async () => {
    const keep = toolRuntime.fn((value: string) =>
      Effect.gen(function* () {
        const records = (yield* LocalStore).open(PLACE)
        yield* records.set('a', { value })
        return { got: yield* records.get<{ value: string }>('a'), keys: yield* records.keys }
      }),
    )
    const registry = testRegistry()
    registry.set(keep, 'kept')
    expect(await settledValue(registry, keep)).toEqual({ got: { value: 'kept' }, keys: ['a'] })
    const other = memoryStore().open(PLACE)
    expect(await Effect.runPromise(other.keys)).toEqual([])
  })

  it('keeps records in IndexedDB under the tool’s own database and store', async () => {
    const factory = new IDBFactory()
    const store = indexedDbStore(() => factory)
    const records = store.open(PLACE)
    await Effect.runPromise(records.set('view-1', { label: 'North ridge', at: [1, 2] }))
    // Another opening (another page load) reads what the first kept, as the structured clone it wrote.
    const again = indexedDbStore(() => factory).open(PLACE)
    expect(await Effect.runPromise(again.get('view-1'))).toEqual({ label: 'North ridge', at: [1, 2] })
    expect(await Effect.runPromise(again.keys)).toEqual(['view-1'])
    await Effect.runPromise(again.remove('view-1'))
    expect(await Effect.runPromise(records.get('view-1'))).toBeUndefined()
    const names = (await factory.databases()).map((d) => d.name)
    expect(names).toEqual([PLACE.database])
  })

  it('refuses a database STORE_CATALOGUE does not list, and creates nothing', async () => {
    const factory = new IDBFactory()
    const records = indexedDbStore(() => factory).open({ ...PLACE, database: 'pgmaps-unlisted' })
    const failed = await Effect.runPromise(Effect.flip(records.get('a')))
    expect(failed.message).toMatch(/pgmaps-unlisted is not in STORE_CATALOGUE/)
    expect(await factory.databases()).toEqual([])
  })
})
