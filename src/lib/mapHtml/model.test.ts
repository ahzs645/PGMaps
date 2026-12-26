import { describe, expect, it } from 'vitest'
import {
  carriesSecret,
  eventProperties,
  geometryBox,
  drawsAny,
  groupLayers,
  isMyLocation,
  keptOnSite,
  marksPerson,
  MY_LOCATION,
  planTiles,
  roundCoordinates,
  sortLayers,
  styleWords,
  tileAddress,
} from './model'

describe('what never goes into a saved map', () => {
  it('refuses an address that carries a key', () => {
    for (const url of [
      'https://tiles.example/{z}/{x}/{y}.png?access_token=pk.abc',
      'https://tiles.example/a.pmtiles?api_key=abc',
      'https://files.example/a.json?X-Amz-Signature=abc&x=1',
      'https://user:secret@tiles.example/{z}/{x}/{y}.png',
    ])
      expect(carriesSecret(url), url).toBe(true)
    for (const url of ['https://tiles.example/{z}/{x}/{y}.png', 'https://maps.example/wms?layers=roads&keyword=a'])
      expect(carriesSecret(url), url).toBe(false)
  })

  it('keeps Avalanche Canada’s forecasts on the site, by source or by credit', () => {
    expect(keptOnSite('avalanche-regions')?.name).toContain('Avalanche Canada')
    expect(keptOnSite('regions', '© Avalanche Canada')).not.toBeNull()
    expect(keptOnSite('ski-runs', '© OpenStreetMap contributors')).toBeNull()
  })

  it('knows the person’s own position', () => {
    expect(isMyLocation(`circle-shared-${MY_LOCATION}`)).toBe(true)
    expect(isMyLocation('circle-shared-stations')).toBe(false)
    expect(isMyLocation(undefined)).toBe(false)
    expect(marksPerson('Your location')).toBe(true)
    expect(marksPerson('Station location 4')).toBe(false)
  })
})

describe('sortLayers', () => {
  const sources = {
    carto: { type: 'vector', url: 'https://tiles.basemaps.cartocdn.com/vector/carto.streets/v1/tiles.json' },
    imagery: {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    },
    parks: { type: 'geojson' },
  }
  it('splits base map, imagery and the page’s own layers', () => {
    const layers = [
      { id: 'background', type: 'background' },
      { id: 'water', type: 'fill', source: 'carto' },
      { id: 'satellite', type: 'raster', source: 'imagery' },
      { id: 'parks-fill', type: 'fill', source: 'parks' },
    ]
    expect(sortLayers(layers, sources, new Set(['background', 'water']))).toEqual({
      basemap: ['background', 'water'],
      satellite: ['satellite'],
      page: ['parks-fill'],
    })
  })
})

it('drops a layer whose shapes its source has none of', () => {
  const lines = ['==', ['geometry-type'], 'LineString']
  expect(drawsAny({ id: 'a', type: 'line', filter: lines }, new Set(['Polygon']))).toBe(false)
  expect(drawsAny({ id: 'a', type: 'line', filter: lines }, new Set(['Polygon', 'MultiLineString']))).toBe(true)
  expect(drawsAny({ id: 'a', type: 'line', filter: ['!=', ['geometry-type'], 'Point'] }, new Set(['Polygon']))).toBe(
    true,
  )
  expect(drawsAny({ id: 'a', type: 'fill' }, new Set(['Point']))).toBe(false)
  expect(drawsAny({ id: 'a', type: 'circle' }, new Set(['Polygon']))).toBe(true)
})

describe('groupLayers', () => {
  it('uses the names a page gives, and leaves out what it calls nothing', () => {
    const groups = groupLayers(
      [
        { id: 'label-anchor', type: 'background' },
        { id: 'workflow-forest', type: 'fill', source: 'a' },
        { id: 'workflow-forest-lines', type: 'line', source: 'a' },
      ],
      { a: { type: 'geojson' } },
      { 'label-anchor': '', 'workflow-forest': 'Stands', 'workflow-forest-lines': 'Stands' },
    )
    expect(groups.map(({ label, layers }) => [label, layers.length])).toEqual([['Stands', 2]])
  })

  const sources = { a: { type: 'geojson' }, b: { type: 'geojson' }, t: { type: 'raster' } }

  it('lists the unnamed parts of one source once, by what they draw, and never a hover layer', () => {
    const groups = groupLayers(
      [
        { id: 'fill-layer-_r_8_', type: 'fill', source: 'a', paint: { 'fill-color': '#0891b2' } },
        { id: 'fill-line-_r_8_', type: 'line', source: 'a' },
        { id: 'fill-sel-_r_8_', type: 'line', source: 'a' },
      ],
      sources,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ label: 'Areas', color: '#0891b2', sources: ['a'] })
    expect(groups[0].layers).toHaveLength(3)
  })

  it('folds a casing into the layer it belongs to, and leaves one that stands alone', () => {
    const line = (id: string, source: string) => ({ id, type: 'line', source })
    const groups = groupLayers(
      [line('ski-run-case', 'a'), line('ski-run', 'a'), line('parcel-border', 'b'), line('curve-layer-rs', 'b')],
      sources,
    )
    expect(groups.map(({ label }) => label)).toEqual(['Lines', 'Parcel border', 'Ski run'])
    expect(groups[2].layers).toEqual(['ski-run', 'ski-run-case'])
  })

  it('puts the topmost first and numbers a name met twice', () => {
    const groups = groupLayers(
      [
        { id: 'weather-radar', type: 'raster', source: 't' },
        { id: 'line-layer-_r_1_', type: 'line', source: 'a' },
        { id: 'line-layer-_r_2_', type: 'line', source: 'b' },
      ],
      sources,
    )
    expect(groups.map(({ label }) => label)).toEqual(['Lines', 'Lines 2', 'Weather radar'])
    expect(new Set(groups.map(({ id }) => id)).size).toBe(3)
  })
})

describe('tiles', () => {
  const box = [-122.9, 53.8, -122.6, 54] as const

  it('keeps the levels up to the one drawn, two finer at most, within the count', () => {
    const at = { zoom: 11, tileSize: 512, minzoom: 0, maxzoom: 14, raster: false }
    const levels = (most: number) => planTiles([...box], at, most).map(({ z }) => z)
    expect(Math.max(...levels(1000))).toBe(13)
    expect(levels(20).length).toBeLessThanOrEqual(20)
    expect(Math.max(...planTiles([...box], { ...at, maxzoom: 9 }, 1000).map(({ z }) => z))).toBe(9)
  })

  it('fills in every kind of address', () => {
    const tile = { z: 3, x: 1, y: 2 }
    expect(tileAddress('/t/{z}/{x}/{y}{ratio}.png', tile)).toBe('/t/3/1/2.png')
    expect(tileAddress('/t/{z}/{x}/{y}.png', tile, 'tms')).toBe('/t/3/1/5.png')
    expect(tileAddress('{quadkey}', tile)).toBe('021')
    const [west, south, east, north] = tileAddress('{bbox-epsg-3857}', { z: 0, x: 0, y: 0 }).split(',').map(Number)
    expect(west).toBeCloseTo(-20037508.34, 1)
    expect([south, east, north].map((n) => Math.abs(n))).toEqual([-west, -west, -west])
  })
})

describe('features', () => {
  it('measures nested and mixed geometry, and nothing for an empty one', () => {
    const point = { type: 'Point', coordinates: [3, 4] }
    const line = {
      type: 'LineString',
      coordinates: [
        [0, 9],
        [1, 2],
      ],
    }
    expect(geometryBox({ type: 'GeometryCollection', geometries: [point, line] })).toEqual([0, 2, 3, 9])
    expect(geometryBox({ type: 'Polygon', coordinates: [] })).toBeNull()
    expect(geometryBox(null)).toBeNull()
  })

  it('hands properties over as a layer event does', () => {
    expect(eventProperties({ name: 'A', tags: { b: 1 }, none: undefined, empty: null })).toEqual({
      name: 'A',
      tags: '{"b":1}',
      empty: null,
    })
  })

  it('finds each property a style reads', () => {
    const words = styleWords([
      {
        layout: { 'text-field': '{name} ({code})' },
        paint: { 'fill-color': ['match', ['get', 'class'], 'a', '#fff'] },
      },
    ])
    for (const name of ['name', 'code', 'class']) expect(words.has(name), name).toBe(true)
    expect(words.has('phone')).toBe(false)
  })

  it('rounds coordinates to a centimetre', () => {
    expect(roundCoordinates([[-122.123456789, 53.9]])).toEqual([[-122.1234568, 53.9]])
  })
})
