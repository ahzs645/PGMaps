import { createHash, randomUUID, webcrypto } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hills, rideNames, type HillFiles, type SkiId } from '../src/ski/catalogue'
import { Directory, File, storage } from './fileSystem'
import { hillFiles } from './skiFiles'

const documents = join(storage, 'documents')
const cache = join(storage, 'cache')
const copies = join(documents, 'ski-hills')
const cached = join(cache, 'ski-hills')

/** A website holding the real hills, and an elevation archive small enough to make up. */
function website(revision = 0) {
  const paths = new Map<string, Uint8Array>()
  const list: Record<string, HillFiles> = {}
  for (const { id } of hills) {
    const files: HillFiles['files'] = {}
    const all = { ...hillFiles(id), 'elevation.pmtiles': new Uint8Array([revision, 1, 2, 3]) }
    for (const [name, bytes] of Object.entries(all)) {
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      const path = id + '/' + sha256.slice(0, 12) + '-' + name.replace('/', '-')
      files[name] = { path, bytes: bytes.length, sha256 }
      paths.set(path, bytes)
    }
    list[id] = { version: String(revision).padStart(12, '0'), files }
  }
  paths.set('index.json', new TextEncoder().encode(JSON.stringify({ format: 1, hills: list })))
  return { paths, list }
}
let site = website()
const online = async (url: string) => {
  const path = new URL(url).pathname.split('/data/ski-hills/')[1]
  const bytes = site.paths.get(path)
  return new Response(bytes && new Uint8Array(bytes), { status: bytes ? 200 : 404 })
}
const offline = async () => {
  throw Error('Offline')
}
const get = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>(online)
const asked = () => get.mock.calls.map(([url]) => new URL(url).pathname.split('/data/ski-hills/')[1])

vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: documents, cache } }))
vi.mock('expo/fetch', () => ({ fetch: get }))
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: webcrypto.subtle.digest.bind(webcrypto.subtle),
  randomUUID,
}))
beforeEach(() => {
  for (const dir of [documents, cache]) mkdirSync(dir, { recursive: true })
  site = website()
  get.mockReset().mockImplementation(online)
})
afterEach(() => rmSync(storage, { recursive: true, force: true }))
const signal = () => new AbortController().signal
const names = (dir: string) => (existsSync(dir) ? readdirSync(dir) : [])

it.each(hills)('opens $name and its ride online without saving anything', async ({ id, ride }) => {
  const { openHillFiles, savedHills } = await import('../src/ski/storage')
  const { loadRide } = await import('../src/ski/loadRide')
  const { readHill } = await import('../src/ski/trails')
  const files = await openHillFiles(id, signal())
  expect(files).toMatchObject({ id, offline: false, elevation: undefined })
  const { data } = await readHill(files.hill.files, files.bytes)
  expect(data.id).toBe(id)
  // The map alone never waits for the ride, nor downloads a terrain archive it does not draw.
  expect(asked()).not.toContain(files.hill.files['ride/terrain.bin'].path)
  const read = async (name: string) => Buffer.from(await files.bytes(name)).toString('base64')
  const { hill } = await loadRide(id, null, rideNames(files.hill), read, signal())
  expect(hill.meta.id).toBe(ride.package)
  expect(asked()).not.toContain(files.hill.files['elevation.pmtiles'].path)
  expect(new Set(asked()).size).toBe(asked().length)
  expect(names(documents)).toEqual([])
  expect(savedHills()).toEqual([])
  // What this visit read is still there without a signal, until iOS empties the cache.
  get.mockClear().mockImplementation(offline)
  const again = await openHillFiles(id, signal())
  expect((await readHill(again.hill.files, again.bytes)).data.id).toBe(id)
  await expect(again.bytes('elevation.pmtiles')).rejects.toThrow('Could not reach the PGMaps website')
})

it('rejects unknown, corrupt, unavailable and cancelled reads', async () => {
  const { openHillFiles } = await import('../src/ski/storage')
  const life = new AbortController()
  const files = await openHillFiles('hart', life.signal)
  get.mockClear()
  await expect(files.bytes('../map.json')).rejects.toThrow('Unknown hill file')
  await expect(files.bytes('constructor')).rejects.toThrow('Unknown hill file')
  expect(get).not.toHaveBeenCalled()
  get.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await expect(files.bytes('map.json')).rejects.toThrow('503')
  get.mockResolvedValueOnce(new Response(new Uint8Array(files.hill.files['map.json'].bytes)))
  await expect(files.bytes('map.json')).rejects.toThrow('Invalid')
  expect(names(cached)).toEqual(['index.json'])
  // Two readers of one file share its download, and one giving up leaves the other's alone.
  const first = new AbortController()
  get.mockClear()
  const both = [files.bytes('map.json', first.signal), files.bytes('map.json')]
  first.abort()
  await expect(both[0]).rejects.toThrow('Cancelled')
  expect((await both[1]).length).toBe(files.hill.files['map.json'].bytes)
  expect(get).toHaveBeenCalledTimes(1)
  // Closing the hill ends its downloads.
  const pending = files.bytes('trees.bin')
  life.abort()
  await expect(pending).rejects.toThrow('Cancelled')
  get.mockImplementation(offline)
  rmSync(cache, { recursive: true })
  await expect(openHillFiles('hart', signal())).rejects.toThrow('Could not reach the PGMaps website')
})

it('saves only when asked, publishes complete copies alone, and opens them without a connection', async () => {
  const { openHillFiles, saveHill, savedHills } = await import('../src/ski/storage')
  const cancel = new AbortController()
  await expect(saveHill('hart', cancel.signal, () => cancel.abort())).rejects.toThrow('Cancelled')
  expect(names(copies)).toEqual([])
  expect(names(cache).filter((name) => name.startsWith('ski-') && name !== 'ski-hills')).toEqual([])
  // What the open map has already read is not downloaded again.
  await (await openHillFiles('hart', signal())).bytes('map.json')
  get.mockClear()
  const progress: number[] = []
  for (const id of ['hart', 'troll'] as const)
    await saveHill(id, signal(), (fraction) => {
      progress.push(fraction)
      expect(savedHills().some((h) => h.id === id)).toBe(false)
    })
  expect(progress.at(-1)).toBe(1)
  expect(asked()).not.toContain(site.list.hart.files['map.json'].path)

  vi.resetModules()
  get.mockClear().mockImplementation(offline)
  rmSync(cache, { recursive: true })
  const disk = await import('../src/ski/storage')
  expect(disk.savedHills().map((h) => h.id)).toEqual(['hart', 'troll'])
  const hart = await disk.openHillFiles('hart', signal())
  expect(hart.offline).toBe(true)
  expect(readFileSync(hart.elevation!)).toEqual(Buffer.from([0, 1, 2, 3]))
  for (const [name, file] of Object.entries(hart.hill.files))
    expect((await hart.bytes(name)).length, name).toBe(file.bytes)
  expect(get).not.toHaveBeenCalled()
  // A damaged file is refused, and a copy missing one is no copy.
  const path = await hart.uri('map.json')
  const bytes = readFileSync(path)
  bytes[0] ^= 1
  writeFileSync(path, bytes)
  await expect(hart.bytes('map.json')).rejects.toThrow('Invalid')
  rmSync(path)
  expect(disk.savedHills().map((h) => h.id)).toEqual(['troll'])
  disk.removeHill('troll')
  disk.removeHill('hart')
  expect(names(copies)).toEqual([])
})

it('keeps a saved hill until its update is complete, in a folder of its own', async () => {
  const { openHillFiles, publishedVersion, saveHill, savedHills } = await import('../src/ski/storage')
  await saveHill('hart', signal(), () => {})
  const old = await openHillFiles('hart', signal())
  site = website(1)
  expect(await publishedVersion('hart', signal())).toBe(site.list.hart.version)
  expect(savedHills()[0].version).toBe(old.hill.version)
  const cancel = new AbortController()
  await expect(saveHill('hart', cancel.signal, () => cancel.abort())).rejects.toThrow('Cancelled')
  expect((await openHillFiles('hart', signal())).elevation).toBe(old.elevation)
  await saveHill('hart', signal(), () => {})
  const next = await openHillFiles('hart', signal())
  expect(next.elevation).not.toBe(old.elevation)
  expect(names(copies)).toEqual(['hart-' + site.list.hart.version])
})

it('forgets cached files no hill uses any more, and the rides older versions of Field saved', async () => {
  const { openHillFiles, removeOldRides, savedHills } = await import('../src/ski/storage')
  await (await openHillFiles('hart', signal())).uri('elevation.pmtiles')
  const before = names(cached)
  site = website(1)
  await openHillFiles('troll', signal())
  expect(before.filter((name) => !names(cached).includes(name))).toHaveLength(1)
  const old = join(copies, 'hart-' + 'a'.repeat(40))
  const other = join(copies, 'notes')
  for (const dir of [old, other]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(old, 'hill.json'), '{}')
  expect(savedHills()).toEqual([])
  removeOldRides()
  expect(names(copies)).toEqual(['notes'])
})

const ids: SkiId[] = hills.map((h) => h.id)
it('has a file for every hill Field lists', () => expect(Object.keys(site.list)).toEqual(ids))
