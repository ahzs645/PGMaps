import { describe, expect, it } from 'vitest'
import { canonicalContent, contentHash, hash64, sameContent } from './hash'
import { distanceMetres, geometryBounds, lengthMetres, simplifyGeometry } from './geometry'
import { estimatedStats, itemLine, itemStats } from './stats'
import { MAX_VERTICES, normaliseContent, normaliseGeometry, readItem, readList, type LibraryItem } from './model'
import { queryItems, tagCounts } from './query'
import { createLibraryStore, memoryBackend } from './store'

function clock(start = Date.parse('2026-12-19T12:00:00Z')) {
  let t = start
  return () => new Date((t += 1000)).toISOString()
}
function ids() {
  let i = 0
  return () => `id${++i}`
}
const store = () => {
  const backend = memoryBackend()
  return { backend, library: createLibraryStore(backend, { now: clock(), newId: ids() }) }
}

const route = {
  kind: 'route' as const,
  title: 'Lake trail',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.75, 53.91],
      [-122.74, 53.92],
      [-122.73, 53.925],
    ],
  },
}

describe('normalising content', () => {
  it('rounds to 5 decimals, drops (0, 0) and repeated vertices, and refuses a one-point line', () => {
    expect(
      normaliseGeometry('route', {
        type: 'LineString',
        coordinates: [
          [-122.123456, 53.987654],
          [0, 0],
          [-122.123459, 53.987651],
          [-122.2, 54],
        ],
      }),
    ).toEqual({
      type: 'LineString',
      coordinates: [
        [-122.12346, 53.98765],
        [-122.2, 54],
      ],
    })
    expect(normaliseGeometry('route', { type: 'LineString', coordinates: [[1, 2]] })).toBeUndefined()
    expect(normaliseGeometry('waypoint', { type: 'LineString', coordinates: [] })).toBeUndefined()
  })

  it('keeps elevations on tracks only and closes area rings', () => {
    expect(
      normaliseGeometry('track', {
        type: 'LineString',
        coordinates: [
          [1, 2, 700.04],
          [1.1, 2.1, 712.36],
        ],
      }),
    ).toEqual({
      type: 'LineString',
      coordinates: [
        [1, 2, 700],
        [1.1, 2.1, 712.4],
      ],
    })
    expect(
      normaliseGeometry('area', {
        type: 'Polygon',
        coordinates: [
          [
            [1, 1],
            [2, 1],
            [2, 2],
          ],
        ],
      }),
    ).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [1, 1],
          [2, 1],
          [2, 2],
          [1, 1],
        ],
      ],
    })
  })

  it('caps vertices, text and tags, and lets a note have no place', () => {
    const long = Array.from({ length: MAX_VERTICES + 100 }, (_, i) => [i / 10000, 50 + i / 10000])
    const content = normaliseContent({
      kind: 'route',
      title: '  A\u0000  name  ',
      notes: 'line one\r\nline two',
      tags: ['Camp', 'camp', ' water '],
      colour: '#ABCDEF',
      geometry: { type: 'LineString', coordinates: long },
    })!
    expect(content.title).toBe('A name')
    expect(content.notes).toBe('line one\nline two')
    expect(content.tags).toEqual(['camp', 'water'])
    expect(content.colour).toBe('#abcdef')
    expect((content.geometry as { coordinates: unknown[] }).coordinates).toHaveLength(MAX_VERTICES)
    expect(normaliseContent({ kind: 'note', title: 'Idea', geometry: null })?.geometry).toBeNull()
    expect(normaliseContent({ kind: 'nope', geometry: null })).toBeNull()
  })

  it('reads stored records back and refuses ones without ids or times', () => {
    const item = {
      id: 'a1',
      createdAt: '2026-12-19T00:00:00Z',
      updatedAt: '2026-12-19T00:00:00Z',
      revision: 2,
      folderId: null,
      ...route,
    }
    expect(readItem(item, contentHash)?.contentHash).toBe(contentHash(normaliseContent(route)!))
    expect(readItem({ ...item, id: '../x' }, contentHash)).toBeNull()
    expect(readItem({ ...item, revision: 0 }, contentHash)).toBeNull()
    expect(readList({ ...item, name: 'L', itemIds: ['a', 'a', 'b', 7], shareId: 'share1' })?.itemIds).toEqual([
      'a',
      'b',
    ])
  })
})

describe('content hash', () => {
  it('is stable over normalised content and ignores notes, tags, colour and elevation', () => {
    const a = normaliseContent(route)!
    const b = normaliseContent({
      ...route,
      title: ' Lake   trail ',
      notes: 'different',
      tags: ['x'],
      colour: '#ff0000',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-122.750001, 53.910001],
          [-122.74, 53.92],
          [-122.73, 53.925],
        ],
      },
    })!
    expect(contentHash(a)).toBe(contentHash(b))
    expect(sameContent(a, b)).toBe(true)
    expect(contentHash({ ...a, kind: 'track' })).not.toBe(contentHash(a))
    expect(contentHash({ ...a, title: 'Other' })).not.toBe(contentHash(a))
    expect(contentHash(a)).toMatch(/^[0-9a-f]{16}$/)
  })

  it('pins the hash so a change of algorithm is deliberate', () => {
    expect(canonicalContent(normaliseContent(route)!)).toBe(
      'route\nLake trail\nL-122.75,53.91;-122.74,53.92;-122.73,53.925',
    )
    expect(hash64('')).toBe(hash64(''))
    expect(contentHash(normaliseContent(route)!)).toMatchInlineSnapshot(`"c077dd34660df313"`)
  })

  it('spreads near inputs over many values', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 20000; i++) seen.add(hash64('waypoint\n\nP' + i))
    expect(seen.size).toBe(20000)
  })
})

describe('geometry', () => {
  const line = normaliseContent(route)!.geometry
  it('measures length, bounds and distance from a point', () => {
    expect(lengthMetres(line)).toBeGreaterThan(1500)
    expect(geometryBounds(line)).toEqual([-122.75, 53.91, -122.73, 53.925])
    expect(distanceMetres([-122.75, 53.91], line)).toBeLessThan(1)
    expect(distanceMetres([-122.6, 53.91], line)).toBeGreaterThan(8000)
    const area = normaliseGeometry('area', {
      type: 'Polygon',
      coordinates: [
        [
          [0, 50],
          [1, 50],
          [1, 51],
          [0, 51],
        ],
      ],
    })!
    expect(distanceMetres([0.5, 50.5], area)).toBe(0)
  })

  it('sums climb and descent from a track and simplifies within tolerance', () => {
    const track = normaliseGeometry('track', {
      type: 'LineString',
      coordinates: [
        [0, 50, 100],
        [0.001, 50, 110],
        [0.002, 50, 105],
        [0.003, 50, 120],
      ],
    })
    const stats = itemStats({ kind: 'track', geometry: track! })!
    expect(stats.gainMetres).toBe(25)
    expect(stats.lossMetres).toBe(5)
    expect(stats.hours).toBeGreaterThan(0)
    expect(stats.heights).toBe('recorded')
    expect(itemStats({ kind: 'route', geometry: normaliseContent(route)!.geometry })).toMatchObject({
      heights: 'none',
      gainMetres: null,
    })
    expect(itemStats({ kind: 'waypoint', geometry: { type: 'Point', coordinates: [1, 1] } })).toBeNull()
    // An accepted personal rate replaces the table's: 5 units an hour against the standard 4.
    const personal = itemStats({ kind: 'track', geometry: track! }, 'hike', { rate: { hike: 5 } })!
    expect(personal.personal).toBe(true)
    expect(stats.personal).toBe(false)
    expect(personal.hours).toBeCloseTo((stats.hours * 4) / 5, 6)
    // Heights sampled for a line without its own are an estimate, credited to the source.
    const line = itemLine({ kind: 'route', geometry: normaliseContent(route)!.geometry })!
    const estimate = estimatedStats({
      ...line,
      elevations: line.distances.map((d) => 700 + d / 100),
      backend: 'open-meteo',
      credit: 'Open-Meteo',
    })
    expect(estimate.heights).toBe('estimated')
    expect(estimate.gainMetres).toBeGreaterThan(0)
    expect(estimate.profile.credit).toBe('Open-Meteo')
    expect(estimatedStats({ ...line, backend: 'open-meteo', credit: 'Open-Meteo' }).heights).toBe('none')
    const wiggly = normaliseGeometry('route', {
      type: 'LineString',
      coordinates: Array.from({ length: 200 }, (_, i) => [i / 1000, 50 + (i % 2) / 1e6]),
    })
    const simple = simplifyGeometry(wiggly!, 5)
    expect(simple?.type === 'LineString' && simple.coordinates.length).toBe(2)
  })
})

describe('queries', () => {
  const at = (i: number) => `2026-12-${String(10 + i).padStart(2, '0')}T00:00:00Z`
  const item = (i: number, patch: Partial<LibraryItem>): LibraryItem => ({
    id: `i${i}`,
    createdAt: at(i),
    updatedAt: at(i),
    revision: 1,
    kind: 'waypoint',
    title: `Item ${i}`,
    notes: '',
    tags: [],
    geometry: { type: 'Point', coordinates: [i, 50] },
    folderId: null,
    contentHash: String(i),
    ...patch,
  })
  const items = [
    item(1, { title: 'Café camp', tags: ['camp'], folderId: 'f1' }),
    item(2, {
      kind: 'route',
      title: 'Ridge',
      geometry: {
        type: 'LineString',
        coordinates: [
          [2, 50],
          [3, 50],
        ],
      },
    }),
    item(3, { notes: 'water source near the camp', tags: ['water', 'camp'] }),
    item(4, { deleted: true, title: 'Gone camp' }),
  ]
  it('searches title, notes and tags without accents, and filters kinds, tags and folders', () => {
    expect(queryItems(items, { text: 'cafe' }).map((i) => i.id)).toEqual(['i1'])
    expect(queryItems(items, { text: 'camp' }).map((i) => i.id)).toEqual(['i3', 'i1'])
    expect(queryItems(items, { kinds: ['route'] }).map((i) => i.id)).toEqual(['i2'])
    expect(queryItems(items, { tags: ['camp', 'water'] }).map((i) => i.id)).toEqual(['i3'])
    expect(queryItems(items, { folderId: 'f1' }).map((i) => i.id)).toEqual(['i1'])
    expect(queryItems(items, { folderId: null }).map((i) => i.id)).toEqual(['i3', 'i2'])
    expect(tagCounts(items)).toEqual([
      { tag: 'camp', count: 2 },
      { tag: 'water', count: 1 },
    ])
  })
  it('sorts by name, distance, newest and a list order', () => {
    expect(queryItems(items, { sort: 'name' }).map((i) => i.title)).toEqual(['Café camp', 'Item 3', 'Ridge'])
    expect(queryItems(items, { sort: 'distance', near: [2.4, 50] }).map((i) => i.id)).toEqual(['i2', 'i3', 'i1'])
    expect(queryItems(items, { list: { itemIds: ['i3', 'i1', 'i4'] } }).map((i) => i.id)).toEqual(['i3', 'i1'])
  })
})

describe('the store', () => {
  it('saves, dedupes, renames with a revision, moves and tombstones', async () => {
    const { backend, library } = store()
    const [saved] = await library.save([route])
    expect(saved.existing).toBe(false)
    expect(saved.item).toMatchObject({ id: 'id1', revision: 1, folderId: null })
    const [again] = await library.save([{ ...route, notes: 'other' }], { dedupe: true })
    expect(again).toMatchObject({ existing: true, item: { id: 'id1' } })
    const renamed = await library.update('id1', { title: 'Lake loop' })
    expect(renamed).toMatchObject({ revision: 2, title: 'Lake loop' })
    expect(renamed.contentHash).not.toBe(saved.item.contentHash)
    const folder = await library.createFolder('Trips')
    await library.move(['id1'], folder.id)
    expect((await library.get('id1'))?.folderId).toBe(folder.id)
    const list = await library.createList('Weekend', { itemIds: ['id1', 'missing'] })
    expect(list.itemIds).toEqual(['id1'])
    await library.deleteFolder(folder.id)
    expect((await library.get('id1'))?.folderId).toBeNull()
    await library.delete(['id1'])
    expect(await library.get('id1')).toBeNull()
    expect(backend.records.items[0]).toMatchObject({ id: 'id1', deleted: true })
    expect((await library.records()).lists[0].itemIds).toEqual([])
  })

  it('orders a list and keeps a share id once made', async () => {
    const { library } = store()
    const saved = await library.save([
      { kind: 'waypoint', title: 'A', geometry: { type: 'Point', coordinates: [1, 1] } },
      { kind: 'waypoint', title: 'B', geometry: { type: 'Point', coordinates: [2, 2] } },
      { kind: 'waypoint', title: 'C', geometry: { type: 'Point', coordinates: [3, 3] } },
    ])
    const list = await library.createList('Stops', { itemIds: saved.map((s) => s.item.id) })
    expect((await library.moveInList(list.id, 'id3', 0)).itemIds).toEqual(['id3', 'id1', 'id2'])
    const shareId = await library.shareId(list.id)
    expect(shareId).toMatch(/^[a-z0-9]{20}$/)
    expect(await library.shareId(list.id)).toBe(shareId)
    expect(shareId).not.toContain(list.id)
  })

  it('refuses an item without a usable shape and leaves the records unchanged', async () => {
    const { backend, library } = store()
    await expect(library.save([{ kind: 'route', geometry: { type: 'Point', coordinates: [1, 1] } }])).rejects.toThrow()
    expect(backend.records.items).toEqual([])
  })
})
