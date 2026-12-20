import { describe, expect, it } from 'vitest'
import { nextGeneration } from './generation'
import { PACK_MAX_BYTES, validPack, type PackResource, type PackSelector } from './model'
import {
  areaSelector,
  defaultPackName,
  demForPage,
  elevationResource,
  markRefreshing,
  newWebPack,
  orphanEntries,
  packBadges,
  packDem,
  packFilePath,
  packGaps,
  parsePackFilePath,
  planWebPack,
  quotaCheck,
  readyWebPack,
  REFRESH_MARK_MS,
  selectorLabel,
  tilesToDelete,
  validWebPackRecord,
  withManifest,
  type WebPackRecord,
} from './webPacks'

// A small view near Prince George, the ground the estimates were measured on.
const VIEW: PackSelector = { kind: 'bounds', bounds: [-121.6, 53.95, -121.48, 54.03] }
const NOW = new Date('2026-12-19T18:00:00Z')

const snapshot = (source: 'avalanche' | 'weather', generation: number, extra: Partial<PackResource> = {}) =>
  ({
    source,
    kind: 'snapshot',
    file: `${source}.g${generation}.json`,
    bytes: 1000,
    fetchedAt: '2026-12-19T15:00:00Z',
    credit: 'credit',
    ...extra,
  }) as PackResource

function ready(id: string, selector = VIEW, contents = { weather: true }): WebPackRecord {
  const record = newWebPack({ id, name: 'Test', selector, contents, now: NOW })
  return readyWebPack(
    record,
    elevationResource(record.tiles.length, record.tiles.length * 30_000, NOW),
    contents.weather
      ? [snapshot('weather', 1, { staleAt: '2026-12-19T18:00:00Z', expiresAt: '2026-12-23T08:00:00Z' })]
      : [],
    [],
  )
}

describe('planning a web pack', () => {
  it('keeps the elevation tiles at the model’s zooms, by their own addresses, and the snapshots asked for', () => {
    const plan = planWebPack(VIEW, { weather: true })
    expect(plan.minZoom).toBe(8)
    expect(plan.maxZoom).toBe(12)
    expect(plan.tileUrls.length).toBeGreaterThan(5)
    expect(plan.tileUrls[0]).toMatch(
      /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\/8\/\d+\/\d+\.png$/,
    )
    expect(plan.tileUrls.some((url) => url.includes('/terrarium/12/'))).toBe(true)
    expect(new Set(plan.tileUrls).size).toBe(plan.tileUrls.length)
    expect(plan.snapshots).toEqual(['weather'])
    expect(plan.estimateBytes).toBe(plan.tileUrls.length * 40_000 + 3_000)
    expect(plan.problem).toBeUndefined()
    // Slope and aspect are worked out in the browser, never kept on the web.
    expect(planWebPack(VIEW, {}).snapshots).toEqual([])
  })

  it('refuses an area too large for one pack', () => {
    const plan = planWebPack({ kind: 'bounds', bounds: [-126, 52, -118, 57] }, {})
    expect(plan.problem).toMatch(/tiles/)
    expect(plan.tileUrls).toEqual([])
  })

  it('plans a corridor round a route', () => {
    const selector = areaSelector({
      mode: 'route',
      view: null,
      drawn: null,
      route: {
        id: 'r1',
        name: 'Ridge',
        line: [
          [-121.6, 54.0, 900],
          [-121.5, 54.02, 1100],
        ],
        library: true,
      },
      bufferMetres: 500,
    })!
    expect(selector).toMatchObject({ kind: 'route', routeId: 'r1', bufferMetres: 500, name: 'Ridge' })
    expect(selector.kind === 'route' && selector.line[0]).toEqual([-121.6, 54.0])
    const corridor = planWebPack(selector, {}).tileUrls.length
    expect(corridor).toBeGreaterThan(0)
    expect(corridor).toBeLessThan(
      planWebPack({ kind: 'bounds', bounds: [-121.6, 53.95, -121.5, 54.05] }, {}).tileUrls.length,
    )
  })
})

describe('the area a form describes', () => {
  it('is the view, clamped to the web map’s latitudes', () => {
    expect(
      areaSelector({ mode: 'view', view: [-200, -89, -100, 10], drawn: null, route: null, bufferMetres: 500 }),
    ).toEqual({
      kind: 'bounds',
      bounds: [-180, -85.05, -100, 10],
    })
    expect(areaSelector({ mode: 'view', view: null, drawn: null, route: null, bufferMetres: 500 })).toBeNull()
  })

  it('is a closed outline once three corners are drawn', () => {
    const drawn: [number, number][] = [
      [-121.6, 54],
      [-121.5, 54],
      [-121.55, 54.05],
    ]
    const selector = areaSelector({ mode: 'draw', view: null, drawn, route: null, bufferMetres: 500 })
    expect(selector).toEqual({ kind: 'polygon', polygon: { type: 'Polygon', coordinates: [[...drawn, drawn[0]]] } })
    expect(
      areaSelector({ mode: 'draw', view: null, drawn: drawn.slice(0, 2), route: null, bufferMetres: 500 }),
    ).toBeNull()
  })

  it('is a plain corridor for a page’s own line, which has no library id to keep', () => {
    const route = {
      id: 'plan-1',
      name: '',
      line: [
        [-121.6, 54],
        [-121.5, 54],
      ] as [number, number][],
    }
    expect(areaSelector({ mode: 'route', view: null, drawn: null, route, bufferMetres: 250 })).toMatchObject({
      kind: 'corridor',
      bufferMetres: 250,
    })
    expect(areaSelector({ mode: 'route', view: null, drawn: null, route: null, bufferMetres: 250 })).toBeNull()
  })
})

describe('a web pack record', () => {
  it('starts partial with every tile it will fetch, and reads back whole once finished', () => {
    const record = newWebPack({ id: 'a', name: 'Near PG', selector: VIEW, contents: { weather: true }, now: NOW })
    expect(record.state).toBe('partial')
    expect(record.pack.generation).toBe(1)
    expect(record.pack.resources).toEqual([])
    expect(record.tiles).toEqual(planWebPack(VIEW, {}).tileUrls)
    expect(validWebPackRecord(record)).toBe(true)
    const done = ready('a')
    expect(done.state).toBe('ready')
    expect(done.pack.resources.map((r) => r.source)).toEqual(['elevation', 'weather'])
    expect(done.bytes).toBe(done.tiles.length * 30_000 + 1000)
    expect(validPack(done.pack)).toBe(true)
    expect(validWebPackRecord(JSON.parse(JSON.stringify(done)))).toBe(true)
    expect(validWebPackRecord({ ...done, state: 'done' })).toBe(false)
    expect(validWebPackRecord({ ...done, pack: { ...done.pack, budgetBytes: 1 } })).toBe(false)
    expect(done.pack.budgetBytes).toBe(PACK_MAX_BYTES)
  })

  it('swaps the snapshots to the next generation on a refresh and names the old files to delete', () => {
    const record = ready('a', VIEW, { weather: true })
    const { pack, obsolete } = nextGeneration(record.pack, [snapshot('weather', 2)])
    const next = withManifest(record, pack)
    expect(next.pack.generation).toBe(2)
    expect(next.pack.resources.map((r) => r.file)).toEqual(['elevation.tiles', 'weather.g2.json'])
    expect(obsolete).toEqual(['weather.g1.json'])
    expect(next.tiles).toBe(record.tiles)
  })

  it('names a default after its route or its place', () => {
    expect(defaultPackName({ ...VIEW, name: 'Hart Ridge' })).toBe('Hart Ridge')
    expect(defaultPackName(VIEW)).toBe('Area at 53.99°N 121.54°W')
    expect(
      selectorLabel({
        kind: 'corridor',
        line: [
          [0, 0],
          [1, 1],
        ],
        bufferMetres: 1000,
      }),
    ).toBe('1 km each side of a line')
  })
})

describe('removing and tidying packs', () => {
  it('deletes only the tiles no remaining pack names', () => {
    expect(tilesToDelete(['a', 'b', 'c', 'c'], [{ tiles: ['b'] } as WebPackRecord])).toEqual(['a', 'c'])
  })

  it('finds what no pack names: stray tiles, a removed pack’s files, an unfinished refresh', () => {
    const record = ready('p1')
    const partial = newWebPack({ id: 'p2', name: 'Half', selector: VIEW, contents: { weather: true }, now: NOW })
    const key = (id: string, file: string) => ({
      url: `https://site.test${packFilePath(id, file)}`,
      pathname: packFilePath(id, file),
    })
    const tile = (url: string) => ({ url, pathname: new URL(url).pathname })
    const orphans = orphanEntries(
      [
        tile(record.tiles[0]),
        tile('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/3/1/1.png'),
        key('p1', 'weather.g1.json'),
        key('p1', 'weather.g2.json'),
        key('p1', 'pack.json.next'),
        key('gone', 'weather.g1.json'),
        key('p2', 'weather.g1.json'),
      ],
      [record, partial],
      NOW,
    )
    expect(orphans).toEqual([
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/3/1/1.png',
      `https://site.test${packFilePath('gone', 'weather.g1.json')}`,
      `https://site.test${packFilePath('p1', 'weather.g2.json')}`,
      `https://site.test${packFilePath('p1', 'pack.json.next')}`,
    ])
  })

  it('leaves a refresh’s next generation alone while its mark is fresh, in any tab', () => {
    const marked = markRefreshing(ready('p1'), NOW)
    expect(marked.refreshing).toEqual({ generation: 2, since: NOW.toISOString() })
    expect(validWebPackRecord(JSON.parse(JSON.stringify(marked)))).toBe(true)
    expect(validWebPackRecord({ ...marked, refreshing: { generation: 'x', since: 'now' } })).toBe(false)
    const key = (file: string) => ({
      url: `https://site.test${packFilePath('p1', file)}`,
      pathname: packFilePath('p1', file),
    })
    const keys = [key('weather.g1.json'), key('weather.g2.json'), key('weather.g0.json')]
    // Under way: g2 is the refresh's; an older stray generation still goes.
    expect(orphanEntries(keys, [marked], NOW)).toEqual([key('weather.g0.json').url])
    // A mark from a page closed midway protects nothing once it is old.
    const later = new Date(NOW.getTime() + REFRESH_MARK_MS)
    expect(orphanEntries(keys, [marked], later)).toEqual([key('weather.g2.json').url, key('weather.g0.json').url])
    // The commit clears the mark.
    const done = withManifest(marked, nextGeneration(marked.pack, [snapshot('weather', 2)]).pack)
    expect(done.refreshing).toBeUndefined()
  })

  it('reads a pack file’s path back, and nothing else', () => {
    expect(parsePackFilePath('/base/__packs/a%20b/weather.g1.json')).toEqual({ id: 'a b', file: 'weather.g1.json' })
    expect(parsePackFilePath('/elevation-tiles-prod/terrarium/8/1/2.png')).toBeUndefined()
  })

  it('counts what a ready pack is missing, apart from tiles the host has none of', () => {
    const record = { ...ready('p1'), missing: [] as string[] }
    record.missing = [record.tiles[1]]
    const held = new Set(record.tiles.slice(3))
    expect(packGaps(record, held, () => false)).toEqual({ tiles: 2, files: ['weather'] })
    expect(packGaps(record, new Set(record.tiles), () => true)).toEqual({ tiles: 0, files: [] })
  })
})

describe('room for a download', () => {
  it('refuses what will not fit with its margin, and warns past the worker’s pressure share', () => {
    expect(quotaCheck(10e6, { usage: 90e6, quota: 100e6 }).problem).toMatch(/room/)
    expect(quotaCheck(10e6, { usage: 70e6, quota: 100e6 }).warning).toMatch(/given up/)
    expect(quotaCheck(10e6, { usage: 1e6, quota: 1e9 })).toEqual({})
    expect(quotaCheck(10e6, {})).toEqual({})
  })
})

describe('the marks on a pack', () => {
  const fmt = (iso: string) => iso.slice(0, 16)

  it('greys an expired avalanche forecast with the time it was valid until', () => {
    const record = readyWebPack(
      newWebPack({ id: 'a', name: 'A', selector: VIEW, contents: { avalanche: true }, now: NOW }),
      elevationResource(1, 1, NOW),
      [snapshot('avalanche', 1, { expiresAt: '2026-12-19T16:00:00Z' })],
      [],
    )
    expect(packBadges(record, NOW, fmt)).toEqual([
      {
        source: 'avalanche',
        tone: 'neutral',
        label: 'Avalanche forecast expired · was valid until 2026-12-19T16:00',
        expired: true,
      },
    ])
    expect(packBadges(record, new Date('2026-12-19T15:00:00Z'), fmt)[0]).toMatchObject({ tone: 'info' })
  })

  it('calls a weather snapshot past three hours an old forecast, and says so when a pack is unfinished or short', () => {
    const record = ready('w')
    expect(packBadges(record, NOW, fmt)).toEqual([
      { source: 'weather', tone: 'warning', label: 'Old forecast · fetched 2026-12-19T15:00' },
    ])
    expect(packBadges(record, new Date('2026-12-19T17:00:00Z'), fmt)[0].tone).toBe('info')
    expect(packBadges(record, new Date('2026-12-24T00:00:00Z'), fmt)[0]).toMatchObject({ expired: true })
    expect(packBadges(record, NOW, fmt, { tiles: 3, files: [] })[0].label).toBe('3 tiles missing')
    const partial = newWebPack({ id: 'p', name: 'P', selector: VIEW, contents: {}, now: NOW })
    expect(packBadges(partial, NOW, fmt)).toEqual([{ source: 'pack', tone: 'warning', label: 'Not finished' }])
  })
})

describe('the DEM a page reads', () => {
  it('is its own online and the pack’s Terrarium tiles once the page opened offline', () => {
    const own = {
      tiles: ['https://tiles.example/{z}/{x}/{y}.webp'],
      encoding: 'terrarium' as const,
      tileSize: 512,
      maxZoom: 15,
    }
    const offline = packDem('Terrain')
    expect(demForPage(true, own, offline)).toBe(own)
    expect(demForPage(false, own, offline)).toEqual({
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      encoding: 'terrarium',
      tileSize: 256,
      maxZoom: 12,
      attribution: 'Terrain',
    })
  })
})
