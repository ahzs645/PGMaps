import { GeoTIFF } from 'geotiff'
import proj4 from 'proj4'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadAreaYear, prepareArea } from './areaImagery'

const utm = proj4('EPSG:4326', '+proj=utm +zone=10 +datum=WGS84 +units=m +no_defs')
function box(x: number, y: number, w: number, h: number) {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ].map(([a, b]) => utm.inverse([496000 + a, 5435000 - b]))
}

const grid = prepareArea({ type: 'Polygon', coordinates: [box(1, 1, 38, 38)] })
const signal = new AbortController().signal

describe('fixed 20 m analysis grid', () => {
  it('counts cell centres only once, omitting holes and cells outside disconnected parts', () => {
    const area = prepareArea({
      type: 'MultiPolygon',
      coordinates: [[box(1, 1, 58, 58), box(21, 21, 18, 18)], [box(81, 1, 18, 18)]],
    })
    expect(area).toMatchObject({
      epsg: 32610,
      resolution: 20,
      west: 496000,
      north: 5435000,
      width: 5,
      height: 3,
      total: 9,
    })
    expect([...area.mask]).toEqual([1, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0])
    const corners = area.corners.map((p) => utm.forward(p).map(Math.round))
    expect(corners).toEqual([
      [496000, 5435000],
      [496100, 5435000],
      [496100, 5434940],
      [496000, 5434940],
    ])
  })
  it('rejects empty or excessive grids before starting a request', () => {
    expect(() => prepareArea({ type: 'Polygon', coordinates: [box(1, 1, 2, 2)] })).toThrow(/no 20 m/)
    expect(() => prepareArea({ type: 'Polygon', coordinates: [box(1, 1, 5100, 20)] })).toThrow(/5 km/)
  })
})

function scene(pc = false, applied = true) {
  const host = pc ? 'sentinel2l2a01.blob.core.windows.net' : 'sentinel-cogs.s3.us-west-2.amazonaws.com'
  const bands = pc ? ['SCL', 'B04', 'B08', 'B12'] : ['scl', 'red', 'nir', 'swir22']
  return {
    id: 'clear',
    properties: {
      datetime: '2024-07-18T19:20:59Z',
      'proj:epsg': 32610,
      'eo:cloud_cover': 2,
      'earthsearch:boa_offset_applied': applied,
      's2:processing_baseline': '05.11',
    },
    assets: Object.fromEntries(
      bands.map((name, i) => {
        const d = i === 1 || i === 2 ? 10 : 20
        return [
          name,
          {
            href: `https://${host}/${name}.tif`,
            'proj:shape': [512, 512],
            'proj:transform': [d, 0, 495980, 0, -d, 5435020],
            'raster:bands': [{ scale: 0.0001, offset: -0.1 }],
          },
        ]
      }),
    ),
  }
}

// Isolate the geotiff decoder. Check the actual source windows requested and
// feed the analysis four 10 m readings per 20 m red/NIR cell.
function mockBands(raw = false, classes = [4, 5, 9, 4]) {
  const windows: number[][] = []
  const bands = [
    classes,
    [50, 150, 100, 100, 50, 150, 100, 100, 100, 100, 0, 100, 100, 100, 100, 100],
    Array(16).fill(300),
    [200, 100, 200, 200],
  ]
  let i = 0
  vi.spyOn(GeoTIFF, 'fromSource').mockImplementation(async () => {
    const index = i++
    const d = index === 1 || index === 2 ? 10 : 20
    return {
      getImage: async () => ({
        isTiled: true,
        getOrigin: () => [495980, 5435020],
        getResolution: () => [d, -d],
        getGeoKeys: () => ({ ProjectedCSTypeGeoKey: 32610 }),
        getWidth: () => 512,
        getHeight: () => 512,
        getTileWidth: () => 512,
        getTileHeight: () => 512,
        readRasters: ({ window }: { window: number[] }) => {
          windows.push(window)
          return bands[index].map((n) => (raw && index > 0 ? n + 1000 : n))
        },
      }),
    } as unknown as GeoTIFF
  })
  return windows
}
const header = async () => new Response(new Uint8Array(16384), { status: 206 })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('summer area imagery', () => {
  it.each([true, false])(
    'reads the native grids, corrects reflectance once and masks bad pixels (offset applied %s)',
    async (applied) => {
      const item = scene(false, applied)
      const cloudier = { ...item, id: 'cloudy', properties: { ...item.properties, 'eo:cloud_cover': 60 } }
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ features: [cloudier, item], numberMatched: 2, links: [{ rel: 'next' }] }),
        )
        .mockImplementation(header)
      vi.stubGlobal('fetch', fetch)
      const windows = mockBands(!applied)
      const sample = await loadAreaYear(grid, 2024, signal)
      expect(new URL(fetch.mock.calls[0][0]).searchParams.get('datetime')).toBe(
        '2024-06-01T00:00:00Z/2024-08-31T23:59:59Z',
      )
      expect(fetch.mock.calls[1][1].headers.Range).toBe('bytes=0-16383')
      expect(windows).toEqual([
        [1, 1, 3, 3],
        [2, 2, 6, 6],
        [2, 2, 6, 6],
        [1, 1, 3, 3],
      ])
      expect(sample).toMatchObject({ id: 'clear', date: '2024-07-18', year: 2024, total: 4, clear: 2, coverage: 0.5 })
      expect([...sample.ndvi]).toEqual([0.5, 0.5, NaN, NaN])
      expect(sample.nbr[0]).toBeCloseTo(0.2)
      expect(sample.nbr[1]).toBeCloseTo(0.5)
      expect(sample.nbr[2]).toBeNaN()
      expect(sample.nbr[3]).toBeNaN()
    },
  )
  it('reads only the scene mask when no cell contains clear land', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [scene()] }))
      .mockImplementation(header)
    vi.stubGlobal('fetch', fetch)
    mockBands(false, [6, 3, 9, 11])
    const sample = await loadAreaYear(grid, 2024, signal)
    expect(sample.coverage).toBe(0)
    expect(sample.ndvi.every(Number.isNaN)).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('uses raw baseline-corrected PC bands if the first AWS range is inaccessible', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [scene()] }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(Response.json({ features: [scene(true)] }))
      .mockResolvedValueOnce(Response.json({ token: 'temporary' }))
      .mockImplementation(header)
    vi.stubGlobal('fetch', fetch)
    mockBands(true)
    const sample = await loadAreaYear(grid, 2024, signal)
    expect([...sample.ndvi]).toEqual([0.5, 0.5, NaN, NaN])
    expect(fetch.mock.calls[4][0]).toBe('https://sentinel2l2a01.blob.core.windows.net/SCL.tif?temporary')
  })
  it('refuses incomplete catalogues and tiles from a different UTM zone', async () => {
    const wrong = scene()
    wrong.properties['proj:epsg'] = 32611
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [scene()], numberMatched: 2 }))
      .mockResolvedValueOnce(Response.json({ features: [wrong] }))
    vi.stubGlobal('fetch', fetch)
    await expect(loadAreaYear(grid, 2024, signal)).rejects.toThrow(/Incomplete/)
    await expect(loadAreaYear(grid, 2024, signal)).rejects.toThrow(/covers this grid/)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('never reads a full-file response or retries after throttling or cancellation', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [scene()] }))
      .mockResolvedValueOnce(new Response('whole file'))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
    vi.stubGlobal('fetch', fetch)
    await expect(loadAreaYear(grid, 2024, signal)).rejects.toThrow(/byte range/)
    await expect(loadAreaYear(grid, 2024, signal)).rejects.toThrow(/429/)
    await expect(loadAreaYear(grid, 2024, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})
