import { archiveMap, storedMap, validMap } from '../src/projects/archive'
import { sceneLayers, type LayerDefinition } from '@/lib/mapApps/projectScene'
import { describe, it, expect } from 'vitest'
import { strFromU8, strToU8, gzipSync } from 'fflate'
import { point, type Place } from '@/lib/mapApps/places'
import { selectTool, savedBoard, type ToolSnapshot } from '../src/offline/toolSnapshots'
import { windowed } from '../src/tools/stationData'
import { MAX_TILES, planTiles, selectArea, tileId, type View } from '../src/offline/area'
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

describe('offline map areas', () => {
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
