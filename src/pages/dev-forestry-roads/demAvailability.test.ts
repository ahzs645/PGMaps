import { describe, expect, it } from 'vitest'
import { fromArrayBuffer, writeArrayBuffer, type GeoTIFF } from 'geotiff'
import {
  DEM_CHECK_MAX_PROJECTS,
  checkGem15Coverage,
  checkHrdemCoverage,
  samplePoints,
  shareInside,
} from './demAvailability'
import { GEM15_BASE } from './gem15Dem'
import { roadProjection } from './terrain'
import type { Coordinate } from './types'

const square = (west: number, south: number, east: number, north: number): number[][] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
]
/** A box of about 2 km round a point (lon/lat). */
const box = (lon: number, lat: number): Coordinate[] => {
  const dLat = 1 / 111.32,
    dLon = dLat / Math.cos((lat * Math.PI) / 180)
  return [
    [lon - dLon, lat + dLat],
    [lon + dLon, lat + dLat],
    [lon + dLon, lat - dLat],
    [lon - dLon, lat - dLat],
  ]
}

describe('sample points and outlines', () => {
  it('samples cell centres over the area, north-west first', () => {
    const points = samplePoints(
      [
        [0, 0],
        [4, 0],
        [4, 2],
        [0, 2],
      ],
      2,
    )
    expect(points).toEqual([
      [1, 1.5],
      [3, 1.5],
      [1, 0.5],
      [3, 0.5],
    ])
  })

  it('counts points inside any polygon, never inside a hole', () => {
    const points = samplePoints(
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      10,
    )
    expect(shareInside(points, [[square(0, 0, 5, 10)]])).toBe(0.5)
    // A hole of 2 × 2 cells in the left half.
    expect(shareInside(points, [[square(0, 0, 5, 10), square(1, 1, 3, 3)]])).toBe(0.46)
    expect(shareInside(points, [[square(0, 0, 5, 10)], [square(5, 0, 10, 10)]])).toBe(1)
  })
})

/** A fake NRCan: the catalogue answers `items`, each outline URL its geometry. */
function nrcan(items: { id: string; extent?: unknown }[], status = 200) {
  const asked: string[] = []
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input)
    asked.push(url)
    if (url.includes('/stac/api/search'))
      return new Response(
        JSON.stringify({
          features: items.map(({ id, extent }) => ({
            id,
            assets: extent
              ? {
                  extent: {
                    href: `https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-lidar/${id}-extent.geojson`,
                  },
                }
              : {},
          })),
        }),
        { status },
      )
    const item = items.find((i) => url.endsWith(`${i.id}-extent.geojson`))
    return new Response(JSON.stringify({ type: 'Feature', properties: {}, geometry: item?.extent }))
  }) as typeof fetch
  return { fetcher, asked }
}

describe("NRCan's coverage, from its LiDAR project outlines", () => {
  const ring = box(-122.75, 53.9)
  const [west, east] = [Math.min(...ring.map((c) => c[0])), Math.max(...ring.map((c) => c[0]))]
  const [south, north] = [Math.min(...ring.map((c) => c[1])), Math.max(...ring.map((c) => c[1]))]
  const middle = (west + east) / 2

  it('measures the share of the area inside the outlines', async () => {
    const { fetcher, asked } = nrcan([
      {
        id: 'BC-west-half-1m',
        extent: { type: 'Polygon', coordinates: [square(west - 1, south - 1, middle, north + 1)] },
      },
      { id: 'BC-elsewhere-1m', extent: { type: 'MultiPolygon', coordinates: [[square(0, 0, 1, 1)]] } },
    ])
    const found = await checkHrdemCoverage(ring, fetcher)
    expect(found).toMatchObject({ state: 'measured', share: 0.5 })
    expect(new URL(asked[0]).searchParams.get('collections')).toBe('hrdem-lidar')
    expect(asked).toHaveLength(3)
  })

  it('says none where no project, or no outline, reaches the area', async () => {
    expect(await checkHrdemCoverage(ring, nrcan([]).fetcher)).toMatchObject({ state: 'none' })
    const away = nrcan([{ id: 'BC-away-1m', extent: { type: 'Polygon', coordinates: [square(0, 0, 1, 1)] } }])
    expect(await checkHrdemCoverage(ring, away.fetcher)).toMatchObject({
      state: 'none',
      reason: expect.stringContaining('do not reach this area'),
    })
  })

  it('leaves the share unknown when a project has no outline or too many cross the area', async () => {
    expect(await checkHrdemCoverage(ring, nrcan([{ id: 'BC-no-outline-1m' }]).fetcher)).toMatchObject({
      state: 'unchecked',
    })
    const many = Array.from({ length: DEM_CHECK_MAX_PROJECTS + 1 }, (_, i) => ({
      id: `BC-${i}-1m`,
      extent: { type: 'Polygon', coordinates: [square(0, 0, 1, 1)] },
    }))
    expect(await checkHrdemCoverage(ring, nrcan(many).fetcher)).toMatchObject({ state: 'unchecked' })
  })

  it('reports a catalogue that fails, never as no coverage', async () => {
    expect(await checkHrdemCoverage(ring, nrcan([], 503).fetcher)).toMatchObject({ state: 'failed' })
  })
})

/** A north-up Float32 15 m DTM in WGS84 UTM, NaN for no data, as GEM-15 writes them. */
async function gemTile(
  epsg: number,
  corner: [number, number],
  size: number,
  value: (col: number, row: number) => number,
): Promise<GeoTIFF> {
  const count = size * size
  const header = writeArrayBuffer(new Uint8Array(count), {
    width: size,
    height: size,
    BitsPerSample: [32],
    SampleFormat: [3],
    SamplesPerPixel: [1],
    StripByteCounts: [count * 4],
    ModelPixelScale: [15, 15, 0],
    ModelTiepoint: [0, 0, 0, corner[0], corner[1], 0],
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: epsg,
    ProjLinearUnitsGeoKey: 9001,
    GeoKeyDirectory: [1, 1, 0, 4, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, epsg, 3076, 0, 1, 9001],
  }) as ArrayBuffer
  const offset = (await (await fromArrayBuffer(header)).getImage()).fileDirectory.StripOffsets[0]
  const bytes = new Uint8Array(offset + count * 4)
  bytes.set(new Uint8Array(header))
  const view = new DataView(bytes.buffer)
  const littleEndian = view.getUint16(0) === 0x4949
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) view.setFloat32(offset + (row * size + col) * 4, value(col, row), littleEndian)
  return fromArrayBuffer(bytes.buffer)
}

describe("GEM-15's coverage, from its files", () => {
  const ring = box(-122.5, 53.5)
  const zone10 = roadProjection(32610)
  const centre = zone10.forward([-122.5, 53.5]) as [number, number]
  // A 3 km tile on GEM-15's grid round the area, holding elevations east of the centre only.
  const corner: [number, number] = [Math.floor((centre[0] - 1500) / 15) * 15, Math.ceil((centre[1] + 1500) / 15) * 15]
  const eastOnly = (col: number) => (corner[0] + (col + 0.5) * 15 >= centre[0] ? 700 : NaN)

  it('measures the share of the area with an elevation', async () => {
    const tile = await gemTile(32610, corner, 200, eastOnly)
    const asked: string[] = []
    const found = await checkGem15Coverage(ring, async (url) => {
      asked.push(url)
      return tile
    })
    expect(asked).toEqual([`${GEM15_BASE}/p50_m130/wm123s53/dtm/zall/mosaic.tif`])
    expect(found.state).toBe('measured')
    expect((found as { share: number }).share).toBeCloseTo(0.5, 1)
  })

  it('says none where no cell is published or every cell is empty, and too large past four cells', async () => {
    expect(await checkGem15Coverage(ring, async () => null)).toMatchObject({ state: 'none' })
    const empty = await gemTile(32610, corner, 200, () => NaN)
    expect(await checkGem15Coverage(ring, async () => empty)).toMatchObject({ state: 'none' })
    const wide: Coordinate[] = [
      [-123.5, 53.2],
      [-118.5, 53.2],
      [-118.5, 53.4],
      [-123.5, 53.4],
    ]
    expect(await checkGem15Coverage(wide, async () => empty)).toMatchObject({ state: 'too-large' })
  })
})
