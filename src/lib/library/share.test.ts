import { describe, expect, it } from 'vitest'
import { readShareFile, readShareLink, LINK_MAX_CHARS } from '../share/envelope'
import { itemsFromFile, itemsFromGeoJson, itemsToGeoJson, itemsToGpx } from './files'
import { libraryGpx } from './gpxExport'
import { PRIVATE_COPY, SHARE_ALL } from '../share/privacy'
import { listShareFile, planListImport, readSharedList, shareList, describeImport } from './share'
import { createLibraryStore, memoryBackend } from './store'
import type { LibraryItemInput } from './model'

function library(prefix: string) {
  let t = Date.parse('2026-12-19T12:00:00Z')
  let i = 0
  const backend = memoryBackend()
  const store = createLibraryStore(backend, {
    now: () => new Date((t += 1000)).toISOString(),
    newId: () => `${prefix}${++i}`,
  })
  return { backend, store }
}

const inputs: LibraryItemInput[] = [
  { kind: 'waypoint', title: 'Camp', notes: 'Flat spot', geometry: { type: 'Point', coordinates: [-122.5, 54.1] } },
  {
    kind: 'route',
    title: 'Ridge walk',
    tags: ['hike'],
    geometry: {
      type: 'LineString',
      coordinates: [
        [-122.5, 54.1],
        [-122.49, 54.11],
      ],
    },
  },
  {
    kind: 'area',
    title: 'Closure',
    colour: '#ff0000',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-122.6, 54],
          [-122.55, 54],
          [-122.55, 54.05],
        ],
      ],
    },
  },
]

async function sharedFrom(prefix: string) {
  const sender = library(prefix)
  const saved = await sender.store.save(inputs)
  const list = await sender.store.createList('Weekend', { itemIds: saved.map((s) => s.item.id) })
  const shareId = await sender.store.shareId(list.id)
  const records = await sender.store.records()
  return { sender, list: records.lists[0], records, shareId }
}

describe('sharing a list', () => {
  it('carries content and one share id, never a local id', async () => {
    const { list, records, shareId } = await sharedFrom('local-secret-')
    const share = shareList(list, records, shareId)
    expect(share.kind).toBe('link')
    if (share.kind !== 'link') return
    expect(share.toleranceM).toBe(0)
    expect(JSON.stringify(share.envelope)).not.toContain('local-secret-')
    expect(JSON.stringify(share.envelope)).not.toMatch(/revision|createdAt|folderId|deleted/)
    const read = readSharedList(readShareLink(share.link))
    expect(read.list.id).toBe(shareId)
    expect(read.list.items.map((item) => item.title)).toEqual(['Camp', 'Ridge walk', 'Closure'])
  })

  it('simplifies long lines to fit a link, and says "file" when even that is too much', async () => {
    const sender = library('s')
    const wiggle = Array.from({ length: 4000 }, (_, i) => [-122 + i / 4000, 54 + Math.sin(i / 3) / 2000])
    const [{ item }] = await sender.store.save([
      { kind: 'track', title: 'Long', geometry: { type: 'LineString', coordinates: wiggle } },
    ])
    const list = await sender.store.createList('Long one', { itemIds: [item.id] })
    const share = shareList(list, await sender.store.records(), 'shareid1')
    expect(share.kind).toBe('link')
    if (share.kind === 'link') {
      expect(share.toleranceM).toBeGreaterThan(0)
      expect(share.link.length).toBeLessThanOrEqual(LINK_MAX_CHARS)
      expect(share.vertices.shared).toBeLessThan(share.vertices.full)
    }
    const many = await sender.store.save(
      Array.from({ length: 400 }, (_, i) => ({
        kind: 'waypoint' as const,
        title: `Point number ${i} with a long descriptive name`,
        notes: `Notes ${i} `.repeat(20),
        geometry: { type: 'Point', coordinates: [-122 + i / 997, 54 + i / 1009] },
      })),
    )
    const big = await sender.store.createList('Big', { itemIds: many.map((m) => m.item.id) })
    const tooBig = shareList(big, await sender.store.records(), 'shareid2')
    expect(tooBig.kind).toBe('file')
    const file = listShareFile(big, await sender.store.records(), 'shareid2')
    expect(file.name).toBe('big.pgmaps.json')
    expect(readSharedList(readShareFile(file.text)).list.items).toHaveLength(400)
  })
})

describe('importing a shared list', () => {
  it('adds new items, reuses ones already kept, and replaces a list with the same share id', async () => {
    const { list, records, shareId } = await sharedFrom('a')
    const share = shareList(list, records, shareId)
    if (share.kind !== 'link') throw Error('expected a link')
    const receiver = library('b')
    // The receiver already has the camp, saved on their own.
    await receiver.store.save([{ ...inputs[0], notes: 'My own note' }])
    const first = planListImport(await receiver.store.records(), readSharedList(readShareLink(share.link)))
    expect(first).toMatchObject({ added: 2, matched: 1, leftOut: 0 })
    expect(describeImport(first)).toContain('1 already in your library')
    const imported = await receiver.store.importList(first)
    expect(imported.shareId).toBe(shareId)
    expect(imported.itemIds[0]).toBe('b1')
    expect((await receiver.store.get('b1'))?.notes).toBe('My own note')

    // The sender drops the area and shares again: the same list is replaced, not duplicated.
    const sender = records
    const newer = { ...list, itemIds: list.itemIds.slice(0, 2), updatedAt: '2026-12-20T00:00:00.000Z' }
    const again = shareList(newer, sender, shareId)
    if (again.kind !== 'link') throw Error('expected a link')
    const second = planListImport(await receiver.store.records(), readSharedList(readShareLink(again.link)))
    expect(second).toMatchObject({ added: 0, matched: 2, leftOut: 1 })
    expect(second.replaces?.id).toBe(imported.id)
    await receiver.store.importList(second)
    const after = await receiver.store.records()
    expect(after.lists).toHaveLength(1)
    expect(after.lists[0].itemIds).toHaveLength(2)
    expect(after.items).toHaveLength(3)
  })

  it('matches a simplified copy with the later full file through the sender hash', async () => {
    const sender = library('s')
    const wiggle = Array.from({ length: 4000 }, (_, i) => [-122 + i / 4000, 54 + Math.sin(i / 3) / 2000])
    const [{ item }] = await sender.store.save([
      { kind: 'track', title: 'Long', geometry: { type: 'LineString', coordinates: wiggle } },
    ])
    const list = await sender.store.createList('Long one', { itemIds: [item.id] })
    const records = await sender.store.records()
    const link = shareList(list, records, 'shareid3')
    if (link.kind !== 'link') throw Error('expected a link')
    const receiver = library('r')
    await receiver.store.importList(
      planListImport(await receiver.store.records(), readSharedList(readShareLink(link.link))),
    )
    const kept = (await receiver.store.records()).items[0]
    expect(kept.originHash).toBe(item.contentHash)
    const file = listShareFile(list, records, 'shareid3')
    const plan = planListImport(await receiver.store.records(), readSharedList(readShareFile(file.text)))
    expect(plan).toMatchObject({ added: 0, matched: 1 })
  })
})

describe('files', () => {
  it('reads GeoJSON parts and GPX, and writes GeoJSON and GPX', () => {
    const read = itemsFromGeoJson({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Lakes' },
          geometry: {
            type: 'MultiPoint',
            coordinates: [
              [1, 50],
              [2, 50],
            ],
          },
        },
        { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [] } },
      ],
    })
    expect(read.items.map((i) => i.title)).toEqual(['Lakes (1)', 'Lakes (2)'])
    expect(read.skipped).toBe(1)
    const gpx =
      '<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">' +
      '<wpt lat="54" lon="-122"><name>Gate</name></wpt>' +
      '<trk><name>Walk</name><trkseg><trkpt lat="54" lon="-122"><ele>700</ele></trkpt><trkpt lat="54.01" lon="-122.01"><ele>720</ele></trkpt></trkseg></trk></gpx>'
    const fromGpx = itemsFromFile('walk.gpx', gpx, { at: '2026-12-19T00:00:00.000Z' })
    expect(fromGpx.items.map((i) => [i.kind, i.title])).toEqual([
      ['waypoint', 'Gate'],
      ['track', 'Walk'],
    ])
    expect((fromGpx.items[1].geometry as { coordinates: number[][] }).coordinates[1]).toEqual([-122.01, 54.01, 720])
  })

  it('exports GPX with labelled viewpoints and track heights, applying privacy only to the copy', async () => {
    const { store } = library('gpx')
    const saved = await store.save([
      { ...inputs[0], title: 'The ridge', tags: ['Viewpoint'] },
      { ...inputs[1], notes: 'keep private' },
      {
        kind: 'track',
        title: 'GPS',
        geometry: {
          type: 'LineString',
          coordinates: [
            [-122, 54, 540],
            [-122, 54.02, 620],
          ],
        },
      },
    ])
    const items = saved.map(({ item }) => item)
    const file = libraryGpx(items, 'Ridge / walk', SHARE_ALL).file!
    expect(file.name).toBe('ridge-walk.gpx')
    expect(file.text).not.toContain(items[0].id)
    const read = itemsFromFile(file.name, file.text, { at: '2026-12-19T00:00:00Z' })
    expect(read.items.map((item) => item.kind)).toEqual(['waypoint', 'route', 'track'])
    expect(read.items[0].tags).toEqual(['viewpoint'])
    expect(read.items[2].geometry).toEqual(items[2].geometry)
    const copy = libraryGpx(items, 'Walk', PRIVATE_COPY)
    expect(copy.file?.text).not.toMatch(/The ridge|keep private|<wpt/)
    expect(copy.message).toMatch(/Left out/)
    expect(libraryGpx([items[0]], 'The ridge', PRIVATE_COPY).file).toBeUndefined()
    expect(items[1].notes).toBe('keep private')
  })

  it('writes a list that reads back as the same items', async () => {
    const { store } = library('f')
    await store.save(inputs)
    const items = (await store.records()).items
    const geojson = itemsToGeoJson(items, 'Weekend')
    expect(itemsFromGeoJson(JSON.parse(JSON.stringify(geojson))).items.map((i) => [i.kind, i.title])).toEqual([
      ['waypoint', 'Camp'],
      ['route', 'Ridge walk'],
      ['area', 'Closure'],
    ])
    const gpx = itemsToGpx(items, 'Weekend & more')
    expect(gpx).toContain('<metadata><name>Weekend &amp; more</name></metadata>')
    expect(itemsFromFile('x.gpx', gpx, { at: '2026-12-19T00:00:00.000Z' }).items).toHaveLength(3)
  })
})
