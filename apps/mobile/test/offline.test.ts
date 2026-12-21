import { archiveMap, storedMap, validMap } from '../src/projects/archive'
import { sceneLayers, type LayerDefinition } from '@/lib/mapApps/projectScene'
import { describe, it, expect } from 'vitest'
import { strFromU8, strToU8, gzipSync } from 'fflate'
import { point, type Place } from '@/lib/mapApps/places'
import { MAP_APPS, type MapAppId } from '@/lib/mapApps/catalogue'
import { areaLevels } from '@/lib/mapApps/boundaries'
import { frameView, reframe } from '../src/offline/frame'
import { recordsSize, sizePreview, streetEstimate } from '../src/offline/estimate'
import { bcOverview, dataCoverage, planCoverage } from '../src/offline/coverage'
import { catalogueSelection } from '../src/offline/catalogue'
import { selectTool, savedBoard, type ToolSnapshot } from '../src/offline/toolSnapshots'
import { windowed } from '../src/tools/stationData'
import {
  MAX_TILES,
  canDownloadArea,
  mapDownloads,
  offlineBasemap,
  planTiles,
  selectArea,
  supportsAreaData,
  tileId,
  type Area,
  type View,
} from '../src/offline/area'
import { localStyle } from '../src/offline/localStyle'
import { transfer, type Download, type Output } from '../src/offline/transfer'
import { readPmtilesHeader } from '../src/basemap/pmtilesHeader'
import { EMPTY_STATE, parseAppState } from '../src/storage/state'

const view: View = {
  camera: { lng: -122.75, lat: 53.914, z: 14 },
  bounds: [-122.75837, 53.90333, -122.74163, 53.92467],
}
const pointInView: Place = { title: 'Test', layer: 'Stops', detail: ['Bus'], geometry: point(-122.75, 53.914) }
const selection = selectArea(view, 'transit', [pointInView])
const request: Download = { name: 'City', selection, includeData: true, zoom: 14 }
const source = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf'
function fakeOutput(template = source) {
  const files = new Map<string, Uint8Array>()
  const chunks: Uint8Array[] = []
  const urls: string[] = []
  const out: Output = {
    async get(url) {
      urls.push(url)
      return url.endsWith('/planet')
        ? strToU8(JSON.stringify({ tiles: [template], maxzoom: 14, vector_layers: [] }))
        : url.includes('/fonts/')
          ? new Uint8Array([10, 0])
          : gzipSync(new Uint8Array([26, 0]))
    },
    async write(name, body) {
      files.set(name, body)
    },
    async append(body) {
      chunks.push(body)
    },
    async finish(prefix) {
      chunks[0] = prefix
    },
  }
  return { files, chunks, urls, out }
}
describe('offline tool data', () => {
  async function roundTrip(snapshot: ToolSnapshot) {
    const selection = selectTool(view, snapshot.kind, snapshot)
    const { out, urls, files } = fakeOutput()
    const info = await transfer({ ...request, selection, zoom: undefined }, out, new AbortController().signal, () => {})
    expect(urls).toEqual([])
    expect(info.tiles).toBe(0)
    const result: Place[] = JSON.parse(strFromU8(files.get('records.json')!))
    expect(info.records).toBe(result.length)
    return result
  }
  it('round-trips a service day and route without leaking unrelated board entries', async () => {
    const row = { name: 'One', minutes: 42, route: 'R', to: 'Downtown', exact: true, pickup: '0' }
    const stops = [
      { ...pointInView, facts: { stop: 'A' } },
      { ...pointInView, facts: { route: 'R' } },
    ]
    const date = '2026-12-11'
    const board = new Map([
      ['A', [row]],
      ['other', [row]],
    ])
    const result = await roundTrip({ kind: 'transit', date, stops, board })
    expect(savedBoard(result)).toEqual({ date, board: new Map([['A', [row]]]) })
    expect(result[1].facts?.route).toBe('R')
    expect(savedBoard(stops)).toBeUndefined()
  })
  it('bounds retained hours to 30 calendar days, preserving gaps, paired stations and zero', async () => {
    const hours = new Map([
      ['2026-01-01T23', 90],
      ['2026-01-02T00', 10],
      ['2026-01-31T00', 0],
    ])
    const place = { ...pointInView, facts: { station: { network: 'BC ENV', id: 'A' } } }
    const second = { ...pointInView, facts: { station: { network: 'BC ENV', id: 'B' } } }
    const result = await roundTrip({
      kind: 'air',
      stations: [
        { place, hours },
        { place: second, hours: new Map([['2026-01-31T00', 3]]) },
      ],
    })
    expect(result[0].facts?.hours).toHaveLength(2)
    const series = windowed(new Map(result[0].facts?.hours), new Map(result[1].facts?.hours), 30)
    expect(series.first[0]).toBe(10)
    expect(series.first[1]).toBeNull()
    expect(series.first.at(-1)).toBe(0)
    expect(series.second?.at(-1)).toBe(3)
  })
  it('retains a profile and at most 15 nearby amenities', async () => {
    const trail: Place = {
      ...pointInView,
      layer: 'Trails',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-122, 53],
          [-122.01, 53],
        ],
      },
    }
    const results = await roundTrip({
      kind: 'parks',
      trail,
      profile: [500, 503],
      amenities: Array.from({ length: 20 }, () => ({ ...pointInView, layer: 'Amenities' })),
    })
    expect(results).toHaveLength(16)
    expect(results[0].facts?.profile).toEqual([500, 503])
  })
  it('saves only the published chapter summary and camera for a story', async () => {
    const story = { ...pointInView, project: 'story', facts: { story: 'a.json' } }
    const chapters = [{ title: 'A', label: 'One', text: 'The first chapter', callout: '', camera: view.camera }]
    const result = await roundTrip({ kind: 'projects', story, chapters })
    expect(result[0].facts?.chapters).toEqual(chapters)
    expect(result[0].geometry).toBeUndefined()
    expect(selectArea(view, 'projects', [story]).places).toEqual([])
    expect(() => selectTool(view, 'canue', { kind: 'projects', story, chapters })).toThrow()
  })
  it('keeps only loaded features, pin coordinates and legends and rejects incomplete or network-only maps', async () => {
    const story = { ...pointInView, project: 'story', facts: { story: 'a.json' } }
    const chapters = [{ title: 'A', label: 'One', text: 'First', callout: '', camera: view.camera }]
    const layer: LayerDefinition = {
      id: 'areas',
      data: '/data/regions.json',
      idProperty: 'id',
      labelProperty: 'name',
      fillColor: '#3399ff',
      lineColor: '#ffffff',
      lineWidth: 1,
      lineOpacity: 1,
      fillOpacity: 0.8,
    }
    const [style] = sceneLayers(
      { layers: [{ id: 'areas', label: 'Areas' }], workspace: { layers: [layer] } },
      { label: 'One', title: 'First', text: '', focus: '', visibleLayerIds: ['areas'] },
      ['areas'],
    )
    const pins: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
    const source: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { name: 'Test' }, geometry: { type: 'Point', coordinates: [0, 0] } }],
    }
    const shown = { style, source, legend: [{ label: 'Areas', color: '#3399ff' }] }
    const map = archiveMap(0, 'Chapter map', { layers: [shown, { style }], pins })!
    expect(map.omitted).toBe(1)
    const [record] = await roundTrip({ kind: 'projects', story, chapters, map })
    expect(storedMap(record)?.frame.layers[0]).toEqual(shown)
    expect(archiveMap(0, 'Tiles only', { layers: [{ style }], pins })).toBeUndefined()
    expect(validMap({ ...map, frame: { layers: [{ style }], pins } })).toBe(false)
    expect(
      validMap({
        ...map,
        frame: { layers: [{ ...shown, raster: { tiles: ['https://invalid/'], opacity: 1 } }], pins },
      }),
    ).toBe(false)
    expect(() =>
      selectTool(view, 'projects', { kind: 'projects', story, chapters, map: { ...map, chapter: 2 } }),
    ).toThrow()
  })
  it('keeps a report trend without incident records or arbitrary extra fields', async () => {
    const trend = {
      category: '',
      from: '2026-01-01',
      to: '2026-01-02',
      stride: 1,
      dates: ['2026-01-01', '2026-01-02'],
      values: [1, 0],
      extra: 'private',
    }
    const result = await roundTrip({ kind: 'crime', trend })
    expect(result[0].facts?.trend?.values).toEqual([1, 0])
    expect(result[0].geometry).toBeUndefined()
    expect(JSON.stringify(result)).not.toContain('private')
    for (const mode of ['canue', 'crime'] as const) expect(selectArea(view, mode, [pointInView]).places).toEqual([])
  })
})

describe('polygon basemap coverage', () => {
  const ring = (a: number, b: number, c: number, d: number) => [
    [a, b],
    [a, d],
    [c, d],
    [c, b],
    [a, b],
  ]
  it('keeps thin corridors, cuts out holes, and deduplicates overlapping parts', () => {
    const frame = ring(0.01, 0.01, 0.21, 0.21)
    const cutout = ring(0.04, 0.04, 0.16, 0.16)
    const bounds: View['bounds'] = [0.01, 0.01, 0.21, 0.21]
    const polygon = { type: 'Polygon' as const, coordinates: [frame, cutout] }
    const result = planTiles(bounds, 14, polygon)
    expect(result.count).toBeLessThan(planTiles(bounds, 14).count)
    const centre = tileId(14, 8196, 8187)
    expect(result.tiles.some((t) => t.id === centre)).toBe(false)
    const sliver = ring(0.098, 0.01, 0.099, 0.21)
    const parts = planTiles(bounds, 14, { type: 'MultiPolygon', coordinates: [[frame, cutout], [sliver], [sliver]] })
    expect(parts.tiles.some((t) => t.id === centre)).toBe(true)
    expect(new Set(parts.tiles.map((t) => t.id)).size).toBe(parts.count)
  })
  it('uses the same polygon in the count, transfer and PMTiles header without changing the data', async () => {
    const geometry: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [0.28, 0],
          [0, 0.28],
          [0, 0],
        ],
      ],
    }
    const area = { ...pointInView, geometry }
    const preview = planCoverage(selection, area, 14)
    expect(preview.selection.places).toBe(selection.places)
    expect(preview.count).toBeLessThan(planTiles(preview.selection.bounds, 14).count)
    const { out, urls, chunks } = fakeOutput()
    const info = await transfer(
      { ...request, selection: preview.selection, includeData: false },
      out,
      new AbortController().signal,
      () => {},
    )
    expect(info.tiles).toBe(preview.count)
    expect(urls.filter((url) => url.includes('/planet/'))).toHaveLength(preview.count)
    expect(readPmtilesHeader(chunks[0]).bounds).toEqual(preview.selection.bounds)
  })
  it('uses regional detail for large areas and rejects open or invalid outlines', () => {
    const geometry: GeoJSON.Polygon = { type: 'Polygon', coordinates: [ring(-125, 50, -120, 54)] }
    expect(planCoverage(selection, { ...pointInView, geometry }).zoom).toBe(9)
    geometry.coordinates[0].pop()
    expect(() => planCoverage(selection, { ...pointInView, geometry })).toThrow()
    expect(() => planCoverage(selection, pointInView)).toThrow()
  })
})

describe('map catalogue downloads', () => {
  it('saves a whole dataset even without a visible map, with exact bytes and no basemap requests', async () => {
    const records = [pointInView, { ...pointInView, title: 'Café', geometry: point(-122, 54) }]
    const signal = new AbortController().signal
    const preview = await catalogueSelection(undefined, { mode: 'food' }, signal, async () => ({ places: records }))
    expect(preview.noView).toBe(true)
    const whole = dataCoverage(preview.selection, records, 'dataset')
    expect(whole.coverage).toBe('Entire dataset')
    expect(whole.bounds[0]).toBeLessThan(-122.75)
    expect(whole.bounds[2]).toBeGreaterThan(-122)
    const { out, files, urls } = fakeOutput()
    const saved = await transfer({ selection: whole, includeData: true, name: 'Food' }, out, signal, () => {})
    expect(saved).toMatchObject({ records: 2, tiles: 0, bytes: sizePreview(records, 'data').bytes })
    expect(JSON.parse(strFromU8(files.get('records.json')!))).toEqual(records)
    expect(urls).toEqual([])
    const single = dataCoverage(selection, [pointInView], 'dataset', true)
    expect(single.coverage).toBe('Filtered results')
    expect(single.bounds[0]).toBeLessThan(single.bounds[2])
    expect(single.bounds[1]).toBeLessThan(single.bounds[3])
    expect(dataCoverage(selection, records, 'view').places).toEqual([pointInView])
    expect(dataCoverage(selection, [], 'dataset', true).reason).toMatch(/No matching/)
  })
  it('uses the chosen shape, including holes and islands, independently of the visible area', () => {
    const ring = (x: number, y: number, size: number) => [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ]
    const boundary: Place = {
      ...pointInView,
      title: 'Two parts',
      geometry: {
        type: 'MultiPolygon',
        coordinates: [[ring(0, 0, 4), ring(1, 1, 2)], [ring(6, 6, 1)]],
      },
    }
    const records: Place[] = [
      ...[0, 0.5, 2, 5, 6.5].map((x) => ({ ...pointInView, geometry: point(x, x) })),
      {
        ...pointInView,
        geometry: {
          type: 'LineString',
          coordinates: [
            [-1, 2],
            [5, 2],
          ],
        },
      },
      { ...pointInView, geometry: { type: 'Polygon', coordinates: [ring(1.5, 1.5, 0.2)] } },
    ]
    const clipped = dataCoverage({ ...selection, reason: 'No records in view' }, records, boundary)
    expect(clipped.places).toEqual([records[0], records[1], records[4], records[5]])
    expect(clipped.reason).toBeUndefined()
    expect(clipped.bounds).toEqual([0, 0, 7, 7])
    expect(clipped.coverage).toBe('Two parts')
    expect(reframe(clipped, view, records)).toBe(clipped)
    expect(dataCoverage(selection, [pointInView], boundary).reason).toMatch(/boundary/)
  })
  it('plans a small BC overview without reading a dataset, and encodes its actual zoom range', async () => {
    const signal = new AbortController().signal
    const draft = await catalogueSelection(view, { mode: 'explorer', basemapOnly: true }, signal, async () => {
      throw Error('Unexpected data fetch')
    })
    const plan = planCoverage({ ...draft.selection, ...bcOverview }, undefined, 7)
    expect(plan.count).toBe(118)
    expect(plan.basemapBytes).toBeGreaterThan(0)
    expect(plan.basemapBytes).toBeLessThan(40_000_000)
    const { out, chunks, files } = fakeOutput()
    const saved = await transfer(
      { name: 'BC', selection: plan.selection, zoom: 7, includeData: false },
      out,
      signal,
      () => {},
    )
    expect(saved).toMatchObject({ records: 0, tiles: plan.count })
    expect(files.has('records.json')).toBe(false)
    expect(readPmtilesHeader(chunks[0])).toMatchObject({ minZoom: 4, maxZoom: 7, bounds: bcOverview.bounds })
  })
  it('reuses the most detailed covering basemap and honours manual choices and removal', () => {
    const data: Area = {
      ...view,
      mode: 'food',
      name: 'Data',
      records: 1,
      tiles: 0,
      bytes: 200,
      id: '16000000-0000-4000-8000-000000000001',
      savedAt: '2026-12-14',
    }
    const bc: Area = {
      ...data,
      ...bcOverview,
      id: '16000000-0000-4000-8000-000000000002',
      records: 0,
      name: 'BC',
      tiles: 118,
      detail: 7,
    }
    const local: Area = {
      ...data,
      id: '16000000-0000-4000-8000-000000000003',
      records: 0,
      name: 'Local',
      tiles: 13,
      detail: 14,
    }
    const areas = [bc, local, data]
    expect(offlineBasemap(data, areas)).toBe(local)
    expect(offlineBasemap({ ...data, basemapId: bc.id }, areas)).toBe(bc)
    expect(offlineBasemap({ ...data, basemapId: 'none' }, areas)).toBeUndefined()
    expect(offlineBasemap({ ...data, basemapId: local.id }, [bc])).toBe(bc)
    expect(offlineBasemap(data, [{ ...local, coverage: 'Custom polygon' }, bc])).toBe(bc)
    expect(offlineBasemap({ ...data, bounds: [0, 0, 1, 1] }, areas)).toBeUndefined()
    expect(offlineBasemap(local, areas)).toBe(local)
    expect(parseAppState(JSON.stringify({ ...EMPTY_STATE, areas })).areas).toEqual(areas)
  })
  const versions = [{ path: '/data/example.json', tag: 'revision' }]
  it.each(MAP_APPS)('previews $title in the current extent, respecting its offline policy', async ({ id }) => {
    if (id === 'projects') {
      expect(canDownloadArea(id)).toBe(false)
      return
    }
    expect(canDownloadArea(id)).toBe(true)
    const calls: MapAppId[] = []
    const { signal } = new AbortController()
    const { selection: preview, records } = await catalogueSelection(
      view,
      { mode: id },
      signal,
      async (mode, sourceSignal, level) => {
        calls.push(mode)
        expect(sourceSignal).toBe(signal)
        expect(level).toBe(areaLevels(id)?.[0])
        return { places: [pointInView, { ...pointInView, geometry: point(0, 0) }], versions }
      },
    )
    expect(records?.length).toBe(supportsAreaData(id) ? 2 : undefined)
    expect(preview.mode).toBe(id)
    expect(preview.bounds).toEqual(view.bounds)
    const data = supportsAreaData(id)
    expect(calls).toEqual(data ? [id] : [])
    expect(preview.places).toEqual(data ? [pointInView] : [])
    expect(preview.versions).toEqual(data ? versions : undefined)
    if (!data) expect(preview.reason).toContain('basemap downloads only')
  })
  it('only lists downloaded guides and project maps in Projects, including renamed copies', () => {
    const copy: Area = {
      ...view,
      mode: 'projects',
      id: 'a',
      name: 'Field trip',
      records: 1,
      tiles: 0,
      savedAt: '2026-12-12',
      bytes: 1024,
    }
    const map = { ...copy, id: 'b', tiles: 50 }
    const streets = { ...map, id: 'c', records: 0 }
    const transit = { ...streets, id: 'd', mode: 'transit' as const }
    const areas = [copy, map, streets, transit]
    expect(mapDownloads(areas, 'projects')).toEqual([copy, map])
    expect(mapDownloads(areas, 'transit')).toEqual([transit])
    expect(mapDownloads([streets], 'projects')).toEqual([])
  })
  it('keeps the current filtered selection including an empty filter, without fetching again', async () => {
    const current = { places: [], versions, note: 'Filtered' }
    const { selection: draft } = await catalogueSelection(
      view,
      { mode: 'food', current },
      new AbortController().signal,
      async () => {
        throw Error('unexpected network request')
      },
    )
    expect(draft).toMatchObject(current)
    expect(draft.reason).toContain('No matching records')
  })
  it('discards a late response after leaving the preview', async () => {
    const controller = new AbortController()
    await expect(
      catalogueSelection(view, { mode: 'ev' }, controller.signal, async () => {
        controller.abort()
        return { places: [pointInView] }
      }),
    ).rejects.toThrow('Cancelled')
  })
})

describe('offline map areas', () => {
  it('rebuilds a paused archive byte for byte and only reuses tiles from the same planet', async () => {
    const tiles = new Map<string, Uint8Array>()
    const checkpoint = {
      async read(version: string, id: number) {
        return tiles.get(version + '/' + id)
      },
      async save(version: string, id: number, body: Uint8Array) {
        tiles.set(version + '/' + id, body)
      },
    }
    const first = fakeOutput()
    const c = new AbortController()
    await expect(
      transfer(request, { ...first.out, checkpoint }, c.signal, (p) => {
        if (p.done === 4) c.abort()
      }),
    ).rejects.toThrow(/Cancelled/)
    expect(tiles.size).toBe(4)
    const resumed = fakeOutput(),
      fresh = fakeOutput()
    const signal = new AbortController().signal
    const stats = await transfer(request, { ...resumed.out, checkpoint }, signal, () => {})
    expect(await transfer(request, fresh.out, signal, () => {})).toEqual(stats)
    expect(resumed.urls.length).toBe(fresh.urls.length - 4)
    expect(resumed.chunks).toEqual(fresh.chunks)
    expect(resumed.files).toEqual(fresh.files)
    const replacement = fakeOutput(source.replace('20261122', '20261212'))
    await transfer(request, { ...replacement.out, checkpoint }, signal, () => {})
    expect(replacement.urls).toHaveLength(fresh.urls.length)
  })
  it('selects complete intersecting shapes from the current results and excludes unsupported sources', () => {
    const line: Place = {
      ...pointInView,
      geometry: {
        type: 'LineString',
        coordinates: [
          [-123, 53.92],
          [-121, 53.92],
        ],
      },
    }
    const outside = { ...pointInView, geometry: point(-122, 53) }
    expect(selectArea(view, 'parks', [outside, line, pointInView]).places).toEqual([line, pointInView])
    expect(selectArea(view, 'parcelmap', [pointInView]).places).toEqual([])
    expect(selectArea(view, 'remediation', [pointInView]).places).toEqual([])
    expect(() => selectArea({ ...view, bounds: [179, 0, -179, 1] }, 'parks', [])).toThrow()
  })
  it('plans bounded downloads without allocating a global grid', () => {
    expect(planTiles(view.bounds, 14).count).toBe(13)
    const large = planTiles([-180, -85, 180, 85], 14)
    expect(large.count).toBeGreaterThan(MAX_TILES)
    expect(large.tiles).toHaveLength(0)
    expect([tileId(6, 10, 20), tileId(14, 2605, 5271), tileId(14, 0, 16383), tileId(12, 810, 995)]).toEqual([
      2249, 147430553, 178956970, 6270366,
    ])
  })
  it('writes a v3 archive with local glyphs and data, reporting actual bytes', async () => {
    const { out, files, chunks, urls } = fakeOutput()
    const info = await transfer(request, out, new AbortController().signal, () => {})
    expect(readPmtilesHeader(chunks[0])).toMatchObject({
      tileType: 'mvt',
      minZoom: 6,
      maxZoom: 14,
      bounds: view.bounds,
    })
    expect(chunks.slice(2)).toHaveLength(13)
    expect(chunks[2]).toEqual(new Uint8Array([26, 0]))
    expect(info).toEqual({
      basemapVersion: '20261122_124456_pt',
      tiles: 13,
      records: 1,
      bytes: [...files.values(), ...chunks].reduce((n, b) => n + b.length, 0),
    })
    expect(new Set(urls).size).toBe(19)
    expect(files.size).toBe(6)
    expect(JSON.parse(strFromU8(files.get('records.json')!))).toEqual(selection.places)
    for (const dark of [true, false])
      expect(JSON.stringify(localStyle('file:///test/map.pmtiles', 'file:///test/', dark))).not.toContain('http')
  })
  it('does no network work for data alone and omits private records from a basemap', async () => {
    const { out, urls, files } = fakeOutput()
    await transfer({ ...request, zoom: undefined }, out, new AbortController().signal, () => {})
    expect(urls).toEqual([])
    expect(files.size).toBe(1)
    const map = fakeOutput()
    await transfer({ ...request, includeData: false }, map.out, new AbortController().signal, () => {})
    expect(map.files.has('records.json')).toBe(false)
  })
  it('refuses a changed host, excessive area, malformed tile or cancellation before committing the directory', async () => {
    const c = new AbortController()
    const bad = fakeOutput(source.replace('tiles.openfreemap.org', 'example.com'))
    await expect(transfer(request, bad.out, c.signal, () => {})).rejects.toThrow(/source/)
    expect(bad.urls).toHaveLength(1)
    const { out, urls, chunks } = fakeOutput()
    await expect(
      transfer({ ...request, selection: { ...selection, bounds: [-180, -85, 180, 85] } }, out, c.signal, () => {}),
    ).rejects.toThrow(/Too many/)
    expect(urls).toHaveLength(0)
    await expect(
      transfer(
        request,
        { ...out, get: async (url) => (url.includes('_pt/') ? strToU8('error') : out.get(url)) },
        c.signal,
        () => {},
      ),
    ).rejects.toThrow(/invalid map tile/)
    await expect(
      transfer(request, out, c.signal, (p) => {
        if (p.done === 2) c.abort()
      }),
    ).rejects.toThrow(/Cancelled/)
    expect(chunks[0][0]).toBe(0)
  })
  it('restores an area by id and rejects unsafe file paths without losing other work', () => {
    const item = {
      ...view,
      mode: 'food',
      id: '89ea0e7b-a2d7-40ef-be6b-617930da98b5',
      name: 'Morning',
      savedAt: new Date().toISOString(),
      tiles: 13,
      bytes: 300000,
      records: 8,
    }
    const state = { ...EMPTY_STATE, areas: [item, { ...item, id: '../field-review' }], activeArea: item.id }
    expect(parseAppState(JSON.stringify(state))).toEqual({ ...state, areas: [item] })
    expect(parseAppState(JSON.stringify({ ...state, activeArea: '../field-review' })).activeArea).toBeUndefined()
  })
})

describe('on-map download selection', () => {
  const rect = { x: 20, y: 80, width: 300, height: 540 }
  const camera = { zoom: 13, bearing: 0, pitch: 0 }
  const unproject = async ([x, y]: [number, number]): Promise<[number, number]> => [x / 100, 10 - y / 100]
  it('uses the actual frame corners and the off-centre midpoint after layout', async () => {
    const v = await frameView(rect, camera, unproject)
    expect(v.bounds).toEqual([0.2, 3.8, 3.2, 9.2])
    expect(v.camera).toEqual({ lng: 1.7, lat: 6.5, z: 13 })
    const into = { ...pointInView, title: 'After pan', geometry: point(2, 5) }
    const framed = reframe(selection, v, [pointInView, into])
    expect(framed.places).toEqual([into])
    expect(selection.places).toEqual([pointInView])
    expect(reframe({ ...selection, toolName: 'Saved guide' }, v, [into]).places).toEqual([pointInView])
    expect(reframe(selection, v, undefined).bounds).toEqual(v.bounds)
    expect(reframe({ ...selection, polygon: { type: 'Polygon', coordinates: [] } }, v, []).bounds).toEqual(
      selection.bounds,
    )
  })
  it('refuses tilted, empty and wrapped rectangles', async () => {
    await expect(frameView(rect, { ...camera, bearing: 90 }, unproject)).rejects.toThrow()
    await expect(frameView(rect, { ...camera, pitch: 15 }, unproject)).rejects.toThrow()
    await expect(frameView({ ...rect, width: 0 }, camera, unproject)).rejects.toThrow()
    await expect(frameView(rect, camera, async ([x, y]) => [x === 20 ? 179 : -179, 10 - y / 100])).rejects.toThrow()
  })
})

describe('offline size preview', () => {
  it('counts actual UTF-8 JSON including delimiters and excludes unwanted content', () => {
    const places = [pointInView, { ...pointInView, title: 'Rivière 👣 "North"' }]
    const exact = strToU8(JSON.stringify(places)).length
    expect(recordsSize(places)).toBe(exact)
    expect(sizePreview(places, 'data', 999).bytes).toBe(exact)
    expect(sizePreview(places, 'map', 999).bytes).toBe(999)
    expect(sizePreview(places, 'both', 999).bytes).toBe(exact + 999)
    expect(recordsSize([])).toBe(0)
  })
  it('uses the chosen zoom, intersecting tiles and the fixed font and metadata cost', () => {
    const bounds: [number, number, number, number] = [-122.81, 53.86, -122.7, 53.94]
    const detailed = planTiles(bounds, 14).tiles
    const fewer = planTiles(bounds, 9).tiles
    expect(streetEstimate([])).toBe(0)
    expect(streetEstimate(fewer)).toBeGreaterThan(400000)
    expect(streetEstimate(detailed)).toBeGreaterThan(streetEstimate(fewer))
    expect(planCoverage({ ...selection, bounds }, undefined, 14).basemapBytes).toBe(streetEstimate(detailed))
    expect(streetEstimate(detailed.slice(0, 5))).toBeLessThan(streetEstimate(detailed))
  })
})
