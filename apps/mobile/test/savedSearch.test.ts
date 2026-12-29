import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { searchOffline, type SearchIndex } from '@/lib/offlineSearch'
import { createEmptyPlan } from '@/maps/outdoors/planModel'
import type { Area } from '../src/offline/area'
import type { SearchRef } from '../src/search/sources'
import { Directory, File, storage } from './fileSystem'

const get = vi.hoisted(() => vi.fn())
vi.mock('expo-constants', () => ({ default: { expoConfig: {} } }))
vi.mock('expo-crypto', () => import('node:crypto'))
vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: storage, cache: storage } }))
vi.mock('expo/fetch', () => ({ fetch: get }))
vi.mock('../src/native/documents', () => ({
  readDocument: (_kind: string, read: (file: File) => unknown) => read(new File(storage, 'picked.zip')),
}))
afterEach(() => rmSync(storage, { recursive: true, force: true }))

const area = (id: string, name: string, records: number) =>
  ({
    id,
    name,
    records,
    mode: 'parks',
    savedAt: '2026-12-20T00:00:00Z',
    tiles: 0,
    bytes: 10,
    bounds: [-123, 53.8, -122.5, 54],
    camera: { lng: -122.75, lat: 53.9, z: 12 },
  }) as Area

it('finds private places, trip features and what is inside downloads, without a network', async () => {
  const { importMiniApp } = await import('../src/miniapps/files')
  const { ownIndex, recordIndexes } = await import('../src/search/sources')
  new Directory(storage, '.').create()
  const zip = readFileSync(new URL('../../../tests/fixtures/indexed.pgmaps.zip', import.meta.url))
  writeFileSync(join(storage, 'picked.zip'), zip)
  const app = (await importMiniApp(undefined, { signal: new AbortController().signal, progress: vi.fn() }))!
  const kept = area('da407e01-473b-47c8-aa7f-e370adeff74e', 'City parks', 1)
  const lost = area('da407e01-473b-47c8-aa7f-e370adeff74f', 'Lost copy', 4)
  mkdirSync(join(storage, 'map-areas', kept.id), { recursive: true })
  writeFileSync(
    join(storage, 'map-areas', kept.id, 'records.json'),
    JSON.stringify([
      {
        title: 'Forests for the World',
        layer: 'Trails',
        detail: ['Shane Lake loop'],
        geometry: { type: 'Point', coordinates: [-122.85, 53.89] },
      },
    ]),
  )
  const own = ownIndex({
    favourites: [],
    downloads: [kept, lost],
    miniMaps: [app],
    library: [],
    plan: {
      ...createEmptyPlan(),
      name: 'Autumn trip',
      waypoints: [{ id: 'a', name: 'Gravel bar', kind: 'camp', lng: -122.7, lat: 53.95, notes: 'dry in September' }],
    },
    notes: [
      { id: 'n', kind: 'point', at: '2026-12-01T00:00:00Z', points: [[-122.8, 53.9]], title: 'Bear sign', note: '' },
    ],
  })
  const told = vi.fn<(indexes: SearchIndex<SearchRef>[], unread: string[]) => void>()
  await recordIndexes([kept, lost], [app], new AbortController().signal, told)
  const [indexes, unread] = told.mock.lastCall!
  expect(unread).toEqual(['Lost copy'])
  const find = (text: string, topic?: 'camping' | 'maps' | 'trails') =>
    searchOffline([own, ...indexes], { text, topic }).hits.map((h) => [h.doc.title, h.doc.source, h.doc.ref.type])
  expect(find('shane')).toEqual([['Forests for the World', 'Trails · City parks', 'record']])
  expect(find('gravel', 'camping')).toEqual([['Gravel bar', 'Autumn trip', 'item']])
  expect(find('baer sign')).toEqual([['Bear sign', 'Field notes', 'note']])
  expect(find('city parks', 'maps')).toEqual([['City parks', 'Download · Parks & Trails', 'download']])
  expect(find('loop trail', 'trails')[0]).toMatchObject(['Loop Trail', expect.any(String), 'feature'])
  expect(get).not.toHaveBeenCalled()

  // Read once: the kept index answers until the copy changes.
  rmSync(join(storage, 'map-areas'), { recursive: true })
  told.mockClear()
  await recordIndexes([kept], [app], new AbortController().signal, told)
  expect(told.mock.lastCall![1]).toEqual([])
})
