import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PackResource, PackSelector } from '../model'
import type { PackDownload, PackIO } from '../transfer'
import { elevationResource, newWebPack, readyWebPack, WEB_PACK_CACHE, type WebPackRecord } from '../webPacks'
import { downloadPack, refreshPack } from './packDownload'
import { packFileUrl, readPacks, removePack, tidyPacks, writePack } from './packIndex'

/**
 * The browser's pack store across two tabs, with IndexedDB from `fake-indexeddb` and an in-memory Cache Storage.
 * "Another tab" is the same calls made in the middle of a download, as a second page would make them.
 */

// The snapshots' own fetch is `transferPack`'s; here it writes the file a refresh asks for, then runs `during`.
let during: (download: PackDownload) => Promise<void> = async () => {}
vi.mock('../transfer', () => ({
  transferPack: async (download: PackDownload, io: PackIO): Promise<PackResource[]> => {
    const file = `weather.g${download.generation}.json`
    await io.write(file, new TextEncoder().encode('{"hours":[]}'))
    await during(download)
    return [
      {
        source: 'weather',
        kind: 'snapshot',
        file,
        bytes: 12,
        fetchedAt: '2026-12-19T18:00:00Z',
        credit: 'Open-Meteo',
      } as PackResource,
    ]
  },
}))

function memoryCaches() {
  const stores = new Map<string, Map<string, Response>>()
  const cache = (entries: Map<string, Response>) => ({
    async match(url: string) {
      return entries.get(url)?.clone()
    },
    async put(url: string, response: Response) {
      entries.set(url, response)
    },
    async delete(url: string) {
      return entries.delete(url)
    },
    async keys() {
      return [...entries.keys()].map((url) => new Request(url))
    },
  })
  return {
    stores,
    async has(name: string) {
      return stores.has(name)
    },
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map())
      return cache(stores.get(name)!)
    },
  }
}

const VIEW: PackSelector = { kind: 'bounds', bounds: [-121.6, 53.95, -121.48, 54.03] }
const WIDE: PackSelector = { kind: 'bounds', bounds: [-121.9, 53.8, -121.3, 54.2] }
const NOW = new Date('2026-12-19T18:00:00Z')
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

let caches: ReturnType<typeof memoryCaches>
const held = (url: string) => caches.stores.get(WEB_PACK_CACHE)?.has(url) ?? false
const signal = () => new AbortController().signal

beforeEach(() => {
  caches = memoryCaches()
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('caches', caches)
  vi.stubGlobal('fetch', async () => new Response(PNG.slice(), { status: 200 }))
  during = async () => {}
})
afterEach(() => {
  vi.unstubAllGlobals()
})

async function readyPack(id: string): Promise<WebPackRecord> {
  const record = newWebPack({ id, name: 'Test', selector: VIEW, contents: { weather: true }, now: NOW })
  const done = readyWebPack(
    record,
    elevationResource(0, 0, NOW),
    [
      {
        source: 'weather',
        kind: 'snapshot',
        file: 'weather.g1.json',
        bytes: 12,
        fetchedAt: '2026-12-19T15:00:00Z',
        credit: 'Open-Meteo',
      },
    ],
    [],
  )
  await writePack(done)
  const cache = await caches.open(WEB_PACK_CACHE)
  await cache.put(packFileUrl(id, 'weather.g1.json'), new Response('{}'))
  return done
}

describe('refreshing a pack while another tab tidies', () => {
  it('keeps the refresh’s new files, so the committed record names files that are there', async () => {
    const record = await readyPack('p1')
    // Tab B opens a page while tab A's refresh has written g2 but not yet the record naming it.
    during = async () => {
      await tidyPacks(await readPacks())
    }
    const next = await refreshPack(record, { signal: signal(), onProgress: () => {} })
    expect(next.pack.resources.map((r) => r.file)).toContain('weather.g2.json')
    expect(held(packFileUrl('p1', 'weather.g2.json'))).toBe(true)
    expect(held(packFileUrl('p1', 'weather.g1.json'))).toBe(false)
    const [saved] = await readPacks()
    expect(saved.pack.generation).toBe(2)
    expect(saved.refreshing).toBeUndefined()
  })

  it('clears its mark when it fails, leaving the committed generation as it was', async () => {
    const record = await readyPack('p1')
    during = async () => {
      throw Error('The forecast server answered 503.')
    }
    await expect(refreshPack(record, { signal: signal(), onProgress: () => {} })).rejects.toThrow(/503/)
    const [saved] = await readPacks()
    expect(saved.refreshing).toBeUndefined()
    expect(saved.pack.generation).toBe(1)
    expect(held(packFileUrl('p1', 'weather.g1.json'))).toBe(true)
    // With the mark gone, the half-written g2 is an orphan for the next tidy.
    await tidyPacks(await readPacks())
    expect(held(packFileUrl('p1', 'weather.g2.json'))).toBe(false)
  })

  it('refuses to commit when a stale mark let a tidy take its files, and keeps the old ones', async () => {
    const record = await readyPack('p1')
    // A refresh that outlived its mark: the tidy runs as if an hour later.
    during = async () => {
      await tidyPacks(await readPacks(), new Date(Date.now() + 3_600_000))
    }
    await expect(refreshPack(record, { signal: signal(), onProgress: () => {} })).rejects.toThrow(/removed/)
    const [saved] = await readPacks()
    expect(saved.pack.resources.map((r) => r.file)).toContain('weather.g1.json')
    expect(held(packFileUrl('p1', 'weather.g1.json'))).toBe(true)
  })
})

describe('removing a pack while it downloads', () => {
  it('does not bring the pack back when the download saves its progress', async () => {
    const record = newWebPack({ id: 'p2', name: 'Half', selector: WIDE, contents: {}, now: NOW })
    expect(record.tiles.length).toBeGreaterThan(80)
    await writePack(record)
    let fetched = 0
    // The storage dialog (or another tab) removes the pack a few tiles in, without stopping the download.
    vi.stubGlobal('fetch', async () => {
      if (++fetched === 10) await removePack('p2')
      return new Response(PNG.slice(), { status: 200 })
    })
    await expect(downloadPack(record, { signal: signal(), onProgress: () => {} })).rejects.toThrow(/removed/)
    expect(await readPacks()).toEqual([])
  })
})
