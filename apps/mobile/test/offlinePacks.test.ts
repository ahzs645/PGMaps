import { afterEach, expect, it, vi } from 'vitest'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decode } from 'fast-png'
import { PMTiles, type Source } from 'pmtiles'
import { encodePng } from '@/lib/offlinePacks/png'
import { readPack } from '@/lib/offlinePacks/model'
import type { Download } from '../src/offline/transfer'
import type { Directory as PhoneDirectory } from 'expo-file-system'
import { Directory, File, storage } from './fileSystem'

vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: storage } }))
vi.mock('expo-crypto', () => ({ randomUUID: () => id }))
vi.mock('../src/field/projectMapFiles', () => ({ fromArea: vi.fn() }))
vi.mock('fast-png', async () => await vi.importActual('fast-png'))
const requests: string[] = []
let weatherTemperature = -4
vi.mock('expo/fetch', () => ({
  fetch: async (url: string) => {
    requests.push(url)
    if (url.endsWith('.png')) {
      const rgba = new Uint8Array(256 * 256 * 4)
      for (let i = 0; i < 256 * 256; i++) {
        const v = 800 + (i % 256) * 15 + 32768
        rgba.set([Math.floor(v / 256), v % 256, 0, 255], i * 4)
      }
      const body = encodePng(rgba, 256, 256)
      return { status: 200, arrayBuffer: async () => body.buffer }
    }
    if (url.includes('open-meteo'))
      return {
        status: 200,
        json: async () => ({
          utc_offset_seconds: -28800,
          current: { temperature_2m: weatherTemperature, time: '2026-12-19T10:00', weather_code: 3, is_day: 1 },
          daily: { time: ['2026-12-19'], temperature_2m_max: [-2], temperature_2m_min: [-9] },
        }),
      }
    return { status: 404 }
  },
}))
afterEach(() => {
  rmSync(storage, { recursive: true, force: true })
  requests.length = 0
})

const id = 'da407e01-473b-47c8-aa7f-e370adeff74e'
it('checks selected offline layers without network access or deleting any files', async () => {
  const { folder } = await import('../src/offline/files')
  const { writePack, summaryOf } = await import('../src/offline/packFiles')
  const { checkDownloads } = await import('../src/field/checkDownloads')
  const dir = folder(id)
  dir.create({ intermediates: true })
  const selection = {
    mode: 'explorer' as const,
    camera: { lng: -122.75, lat: 53.91, z: 12 },
    bounds: [-122.76, 53.9, -122.74, 53.92] as [number, number, number, number],
    places: [],
  }
  const pack = await writePack(dir, id, 'Creek', selection, { elevation: true }, new AbortController().signal, () => {})
  const area = {
    ...selection,
    id,
    name: pack.name,
    savedAt: pack.createdAt,
    tiles: 0,
    records: 0,
    bytes: 0,
    pack: summaryOf(pack),
  }
  const count = requests.length
  expect((await checkDownloads([area], [area])).problems).toEqual([])
  const path = join(dir.uri, 'elevation.g1.pmtiles')
  writeFileSync(path, 'incomplete')
  const orphan = join(dir.uri, 'elevation.g2.pmtiles')
  writeFileSync(orphan, 'unused')
  expect((await checkDownloads([area], [area])).problems.join()).toMatch(/Creek.*elevation/)
  expect(existsSync(orphan)).toBe(true)
  expect(requests).toHaveLength(count)
})
const memory = (bytes: Uint8Array): Source => ({
  getKey: () => 'file',
  getBytes: async (offset: number, length: number) => ({ data: bytes.slice(offset, offset + length).buffer }),
})

it('writes a terrain pack beside the streets, recovers an interrupted swap and refreshes by generation', async () => {
  const { writePack, readManifest, checkPack, readSnapshots, replaceSources, restoreSources, terrainFiles } =
    await import('../src/offline/packFiles')
  // The test double stands in for expo-file-system's Directory (mocked above).
  const dir = new Directory(storage, id) as unknown as PhoneDirectory
  dir.create()
  const selection = {
    mode: 'explorer' as const,
    camera: { lng: -122.75, lat: 53.91, z: 12 },
    bounds: [-122.76, 53.9, -122.74, 53.92] as [number, number, number, number],
    places: [],
  }
  const pack = await writePack(
    dir,
    id,
    'Test',
    selection,
    { slope: true, weather: true },
    new AbortController().signal,
    () => {},
  )
  expect(pack.resources.map((r) => r.file)).toEqual(['elevation.g1.pmtiles', 'slope.g1.pmtiles', 'weather.g1.json'])
  const elevation = new Uint8Array(readFileSync(join(storage, id, 'elevation.g1.pmtiles')))
  const header = await new PMTiles(memory(elevation)).getHeader()
  expect(header).toMatchObject({ minZoom: 8, maxZoom: 12, tileType: 2 })
  const x = Math.floor(((-122.75 + 180) / 360) * 4096)
  const y = Math.floor(((1 - Math.asinh(Math.tan((53.91 * Math.PI) / 180)) / Math.PI) / 2) * 4096)
  const tile = await new PMTiles(memory(elevation)).getZxy(12, x, y)
  expect(decode(new Uint8Array(tile!.data)).width).toBe(256)
  expect(checkPack(dir, pack)).toMatchObject({ ok: true, broken: [] })
  expect(terrainFiles(dir, pack).slope).toMatch(/slope\.g1\.pmtiles$/)

  // A crash between the two steps of a swap leaves only pack.json.next: reading finishes the swap.
  const manifest = join(storage, id, 'pack.json')
  writeFileSync(manifest + '.next', readFileSync(manifest))
  rmSync(manifest)
  expect(readManifest(dir)?.generation).toBe(1)
  expect(existsSync(manifest)).toBe(true)

  // A refresh writes generation 2 beside generation 1 and deletes the old weather only after the rename.
  weatherTemperature = 3
  const next = await replaceSources(dir, pack, ['weather'], new AbortController().signal, () => {})
  expect(next.generation).toBe(2)
  expect(next.resources.map((r) => r.file)).toEqual(['elevation.g1.pmtiles', 'slope.g1.pmtiles', 'weather.g2.json'])
  expect(readPack(readFileSync(manifest, 'utf8')).generation).toBe(2)
  expect(readdirSync(join(storage, id)).sort()).toEqual([
    'elevation.g1.pmtiles',
    'pack.json',
    'pack.json.previous',
    'slope.g1.pmtiles',
    'weather.g1.json',
    'weather.g2.json',
  ])
  expect(checkPack(dir, next)).toMatchObject({ ok: true, orphans: [] })
  expect(requests.filter((u) => u.endsWith('.png')).length).toBeGreaterThan(0)

  // A truncated archive is found and its derived layer is repaired with it.
  writeFileSync(join(storage, id, 'elevation.g1.pmtiles'), elevation.subarray(0, 100))
  const { repairPlan } = await import('../src/offline/packFiles')
  expect(repairPlan(dir, next)).toEqual(['elevation', 'slope'])

  // A damaged manifest gives way to the one before it; a damaged forecast goes back without the network.
  const committed = readFileSync(manifest)
  writeFileSync(manifest, committed.subarray(0, 40))
  expect(readManifest(dir)?.resources.map((r) => r.file)).toContain('weather.g1.json')
  writeFileSync(manifest, committed)
  writeFileSync(join(storage, id, 'weather.g2.json'), '{')
  const asked = requests.length
  expect(await restoreSources(dir, next, ['elevation', 'slope'])).toBeUndefined()
  const back = (await restoreSources(dir, next, ['weather']))!
  expect(back.restored).toEqual(['weather'])
  expect((await readSnapshots(dir, readManifest(dir)!)).weather).toBeDefined()
  expect(existsSync(join(storage, id, 'weather.g2.json'))).toBe(false)
  expect(requests).toHaveLength(asked)
})

it('keeps elevation tiles in a checkpoint beside street tiles, so neither purges the other', async () => {
  const { checkpoint, pendingDownloads, restoreDownload } = await import('../src/offline/checkpoint')
  const request: Download = {
    selection: {
      mode: 'explorer',
      camera: { lng: -122.7, lat: 53.9, z: 12 },
      bounds: [-122.71, 53.89, -122.69, 53.91],
      places: [],
    },
    includeData: false,
    zoom: 12,
    name: 'Terrain',
    pack: { elevation: true },
  }
  const streets = await checkpoint(id, request)
  const terrain = await checkpoint(id, request)
  const png = encodePng(new Uint8Array(4 * 4 * 4).fill(255), 4, 4)
  await streets.save('20261201_001', 1, Uint8Array.of(26, 1))
  await terrain.save('dem_terrarium_v1', 1, png)
  expect(await streets.read('20261201_001', 1)).toEqual(Uint8Array.of(26, 1))
  expect(await terrain.read('dem_terrarium_v1', 1)).toEqual(png)
  expect(pendingDownloads()[0].done).toBe(2)
  expect((await restoreDownload(id)).pack).toEqual({ elevation: true })
  // A new street edition purges old street tiles only.
  const reopened = await checkpoint(id, request)
  expect(await reopened.read('20261215_001', 1)).toBeUndefined()
  expect(await reopened.read('dem_terrarium_v1', 1)).toEqual(png)
})
