import { readFileSync } from 'node:fs'
import { ALL_HIKES, readHikeGuide, saveHikes } from '@/lib/library/hikes'
import { libraryGpx } from '@/lib/library/gpxExport'
import { itemsFromGpx } from '@/lib/library/files'
import { draftSeed, draftTrail, parseTrailPoint, setDraftPoint } from '@/lib/library/trailDraft'
import { listShareFile, readSharedList } from '@/lib/library/share'
import { readShareFile } from '@/lib/share/envelope'
import { SHARE_ALL } from '@/lib/share/privacy'
import { libraryMapData } from '../src/library/mapData'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { planListImport } from '@/lib/library/share'
import { createLibraryStore } from '@/lib/library/store'
import { LIBRARY_SCHEMA_VERSION, sqliteBackend, type LibraryDatabase } from '../src/library/sqliteBackend'
import { incomingLink } from '../src/navigation/inbox'
import { SITE } from '@/lib/mapApps/links'
import { readShareAsList } from '@/lib/trips/share'
import { shareLink, phoneShareLink, readShareLink } from '@/lib/share/envelope'
import { streetsAround } from '@/lib/trips/offline'
import { isLibraryAddress } from '../src/library/links'
import { validArea, type Area } from '../src/offline/area'
import { listPoints, savedTripMap, tripMapDownload } from '../src/offline/tripMap'

vi.mock('expo-constants', () => ({ default: {} }))

function database(sqlite = new DatabaseSync(':memory:')) {
  const db: LibraryDatabase = {
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
    getAllAsync: async <T>(sql: string, ...args: (string | number | null)[]) => sqlite.prepare(sql).all(...args) as T[],
    getFirstAsync: async <T>(sql: string) => (sqlite.prepare(sql).get() as T | undefined) ?? null,
  }
  return { sqlite, db }
}

function library(sqlite: DatabaseSync) {
  let t = Date.parse('2026-12-19T12:00:00Z')
  let i = 0
  return createLibraryStore(
    sqliteBackend(async () => database(sqlite).db),
    { now: () => new Date((t += 1000)).toISOString(), newId: () => 'r' + ++i },
  )
}

describe('the library in SQLite', () => {
  it('reopens separate track legs and one completion after a background save retry', async () => {
    const sqlite = new DatabaseSync(':memory:')
    const store = library(sqlite)
    const [saved] = await store.save([
      {
        kind: 'route',
        title: 'Lake hike',
        geometry: {
          type: 'LineString',
          coordinates: [
            [-122, 54],
            [-122, 54.05],
          ],
        },
      },
    ])
    const legs = [54, 54.04].map((lat, i) => ({
      kind: 'track' as const,
      title: 'Leg ' + i,
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [-122, lat],
          [-122, lat + 0.01],
        ],
      },
    }))
    for (let attempt = 0; attempt < 2; attempt++) {
      await store.checkIn(
        saved.item.id,
        'Walk',
        '2026-12-19T11:00:00Z',
        { seconds: 2200, metres: 2220, climb: 15 },
        legs,
      )
    }
    const reopened = library(sqlite)
    expect((await reopened.get(saved.item.id))?.visits).toHaveLength(1)
    const tracks = (await reopened.records()).items.filter((i) => i.kind === 'track')
    expect(tracks).toHaveLength(2)
    expect(tracks.map((i) => i.geometry)).toEqual(expect.arrayContaining(legs.map((i) => i.geometry)))
  })

  it('opens a BC hike, exports it to another library and keeps a manual copy after reopening', async () => {
    const guide = readHikeGuide(readFileSync(new URL('../../../src/lib/library/bc-hikes.zip', import.meta.url)))
    const route = guide.search('Shane Lake', { ...ALL_HIKES, shape: 'Loop' })[0]
    const sqlite = new DatabaseSync(':memory:')
    const store = library(sqlite)
    const saved = await saveHikes(store, guide, [route])
    const original = saved.items[0]
    await store.update(original.id, { stages: [{ kind: 'camp', name: 'Private campsite', km: 2 }] })
    await store.checkIn(original.id, 'Hiked', undefined, { seconds: 3700, metres: 4800, climb: 54 })
    const persisted = await library(sqlite).get(original.id)
    expect(persisted?.trail?.terrain?.profile).toEqual(guide.detail(route).profile)
    expect(persisted?.visits?.[0].completion?.seconds).toBe(3700)
    expect(persisted?.stages?.[0].name).toBe('Private campsite')
    const displayed = libraryMapData(saved.items, route.title)
    expect(displayed.shapes.features).toHaveLength(1)
    expect(displayed.points.features).toHaveLength(3)
    const file = listShareFile(saved.list, await store.records(), 'BcWalks1234')
    expect(file.text).not.toContain('Private campsite')
    const next = library(new DatabaseSync(':memory:'))
    const shared = readSharedList(readShareFile(file.text))
    await next.importList(planListImport(await next.records(), shared))
    const items = (await next.records()).items
    expect(items).toHaveLength(saved.items.length)
    const gpx = libraryGpx(items, route.title, SHARE_ALL)
    const imported = itemsFromGpx(gpx.file!.text, '2026-12-01T00:00:00Z').items.find((i) => i.kind === 'route')
    expect(imported?.source?.attribution).toContain('OpenStreetMap')
    expect(imported?.geometry).toEqual(original.geometry)
    const seed = draftSeed(original)
    const moved = setDraftPoint(seed.kind, seed.points, parseTrailPoint('53.89, -122.84')!, '4')
    const draft = draftTrail(seed.kind, moved, seed.name, 'Meet here', original)!
    const [copy] = await store.save([draft])
    const reopened = library(sqlite)
    expect((await reopened.get(copy.item.id))?.notes).toBe('Meet here')
    expect((await reopened.get(original.id))?.geometry).toEqual(original.geometry)
  })
  it('keeps items, folders, lists in order and tombstones across a reopen', async () => {
    const sqlite = new DatabaseSync(':memory:')
    const a = library(sqlite)
    const folder = await a.createFolder('Trips')
    const saved = await a.save(
      [
        { kind: 'waypoint', title: 'Gate', geometry: { type: 'Point', coordinates: [-122.5, 54] } },
        {
          kind: 'track',
          title: 'Walk',
          geometry: {
            type: 'LineString',
            coordinates: [
              [-122.5, 54, 700],
              [-122.49, 54.01, 720],
            ],
          },
        },
        { kind: 'note', title: 'Idea', geometry: null },
      ],
      { folderId: folder.id },
    )
    const list = await a.createList('Day one', { itemIds: saved.map((s) => s.item.id) })
    await a.moveInList(list.id, saved[2].item.id, 0)
    await a.delete([saved[0].item.id])
    const b = library(sqlite)
    const records = await b.records()
    expect(records.items.map((i) => i.title).sort()).toEqual(['Idea', 'Walk'])
    expect(records.lists[0].itemIds).toEqual([saved[2].item.id, saved[1].item.id])
    expect(records.items.find((i) => i.kind === 'track')?.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [-122.5, 54, 700],
        [-122.49, 54.01, 720],
      ],
    })
    expect(sqlite.prepare('SELECT deleted FROM items WHERE id = ?').get(saved[0].item.id)).toEqual({ deleted: 1 })
    expect(sqlite.prepare('PRAGMA user_version').get()).toEqual({ user_version: LIBRARY_SCHEMA_VERSION })
  })

  it('refuses a newer schema and leaves out a row that fails its check', async () => {
    const newer = database()
    newer.sqlite.exec('PRAGMA user_version = 99')
    await expect(
      createLibraryStore(
        sqliteBackend(async () => newer.db),
        { now: () => '' },
      ).records(),
    ).rejects.toThrow(/Update PGMaps/)
    const sqlite = new DatabaseSync(':memory:')
    const a = library(sqlite)
    await a.save([{ kind: 'waypoint', title: 'Ok', geometry: { type: 'Point', coordinates: [1, 1] } }])
    sqlite.exec(`INSERT INTO items VALUES ('bad', 'x', 0, 'h', NULL, '{"id":"../bad"}')`)
    expect((await library(sqlite).records()).items.map((i) => i.title)).toEqual(['Ok'])
  })
})

describe('share links in the inbox', () => {
  const envelope = { v: 1 as const, kind: 'library-list' as const, data: { id: 'abc', name: 'L', items: [] } }
  it('takes the site link and every Field scheme, and nothing else', () => {
    const link = shareLink(envelope)
    expect(link.startsWith(SITE + '/s#share=v1.')).toBe(true)
    expect(incomingLink(link)).toEqual({ kind: 'library', url: link })
    for (const scheme of ['pgmaps-field', 'pgmaps-field-dev', 'pgmaps-field-preview'] as const)
      expect(incomingLink(phoneShareLink(link, scheme))?.kind).toBe('library')
    expect(incomingLink('https://evil.example/s#share=v1.abc')).toBeUndefined()
    expect(incomingLink(SITE + '/s#share=v1.' + 'a'.repeat(9000))).toBeUndefined()
  })
  it('opens a shared trip as a list of its places, which a newer link of the same trip replaces', async () => {
    const stop = (id: string, name: string, done = false) => ({ id, name, at: [-122.75, 53.91], done })
    const link = (stops: unknown[]) =>
      shareLink({ v: 1, kind: 'trip-plan', data: { id: 'demo', name: 'City day', days: [{ id: 'd1', stops }] } })
    const sent = link([stop('a', 'City Hall')])
    expect(incomingLink(sent)).toEqual({ kind: 'library', url: sent })
    const store = library(new DatabaseSync(':memory:'))
    const open = async (url: string) =>
      store.importList(planListImport(await store.records(), readShareAsList(readShareLink(url))))
    await open(sent)
    await open(link([stop('a', 'City Hall', true), stop('b', 'Lunch')]))
    const { lists, items } = await store.records()
    expect(lists.map((list) => [list.name, list.itemIds.length])).toEqual([['City day', 2]])
    expect(items.map((item) => item.title).sort()).toEqual(['City Hall', 'Lunch'])
  })
})

describe('a list kept for offline', () => {
  const point = (lng: number, lat: number) => ({
    geometry: { type: 'Point' as const, coordinates: [lng, lat] as [number, number] },
  })
  it('recognises what to open: a share link from any site, or a plain address', () => {
    expect(isLibraryAddress('http://trip.example.com/#share=v1.abc')).toBe(true)
    expect(isLibraryAddress('trip.example.com')).toBe(true)
    expect(isLibraryAddress('https://example.com/map.zip')).toBe(false)
    expect(isLibraryAddress('https://drive.google.com/file/d/abc/view')).toBe(false)
  })
  it('saves a valid area anywhere, and finds it again only for the same places', () => {
    const points = listPoints([point(126.978, 37.566), point(127.0, 37.55), { geometry: null }])
    const plan = streetsAround(points)!
    const { name, zoom, selection } = tripMapDownload('City day', points, plan)
    const area: Area = {
      id: '00000000-0000-4000-8000-000000000001',
      name,
      mode: selection.mode,
      camera: selection.camera,
      bounds: selection.bounds,
      coverage: selection.coverage,
      detail: zoom,
      savedAt: '2027-01-01T00:00:00Z',
      records: 0,
      tiles: plan.tiles,
      bytes: 1000,
    }
    expect(validArea(area)).toBe(true)
    // As it comes back from the state document.
    const kept = [JSON.parse(JSON.stringify(area)) as Area]
    expect(savedTripMap(kept, streetsAround(points)!)?.id).toBe(area.id)
    expect(savedTripMap(kept, streetsAround([...points, [126.92, 37.55]])!)).toBeUndefined()
  })
})
