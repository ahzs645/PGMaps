import { pointCells, emptyCells, pointCell } from './pointCells'
import { describe, expect, it } from 'vitest'
import type { Polygon } from 'geojson'
import { fromArrayBuffer, writeArrayBuffer } from 'geotiff'
import proj4 from 'proj4'
import { projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { productById } from './bcLidarIndex'
import {
  AREA_PAGE,
  areaTilesRequest,
  hullRing,
  parseAreaTiles,
  readAreaIndex,
  readTileEvidence,
  surveyKey,
  surveyPointCloudCountRequest,
  type TileOutline,
} from './lidarBcArea'
import { areaCoverage, verdictFor } from './lidarBcAreaCoverage'
import { measureDemFiles, sampleGrid, SAMPLE } from './demFileCoverage'

const box = (west: number, south: number, east: number, north: number): Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
})

let nextId = 1
const tile = (
  geometry: Polygon,
  properties: Partial<TileOutline['properties']> & { year: number; oper_name: string },
): TileOutline => ({
  type: 'Feature',
  geometry,
  properties: { OBJECTID: nextId++, maptile: 'x', s3Url: 'https://example/x.tif', ...properties },
})

// 093i003, the 1:20,000 sheet NDMP Floodplains 2019 published with elevations only in its SW 1:2,500 square.
const SHEET = box(-121.6, 54.0, -121.4, 54.1)
const SW_SQUARE = box(-121.6, 54.0, -121.575, 54.0125)

describe('LidarBC tiles under an area', () => {
  it('sends a part as its clockwise convex hull', () => {
    const ring = hullRing([
      [0, 0],
      [1, 0],
      [0.5, 0.2],
      [1, 1],
      [0, 1],
      [0, 0],
    ])
    expect(ring[0]).toEqual(ring.at(-1))
    // Clockwise: negative signed area.
    let twice = 0
    for (let i = 0; i < ring.length - 1; i++) twice += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
    expect(twice).toBeLessThan(0)
    expect(ring).toHaveLength(5)
    expect(() =>
      hullRing([
        [0, 0],
        [1, 1],
        [2, 2],
      ]),
    ).toThrow('no area')
  })

  it('asks for outlines in lon/lat, one page at a time', () => {
    const { url, body } = areaTilesRequest(productById('dem20000')!, hullRing(SHEET.coordinates[0]), AREA_PAGE)
    expect(url).toMatch(/LiDAR_BC_S3_Public\/FeatureServer\/6\/query$/)
    expect(body.get('returnGeometry')).toBe('true')
    expect(body.get('outSR')).toBe('4326')
    expect(body.get('resultOffset')).toBe(String(AREA_PAGE))
    expect(body.get('f')).toBe('geojson')
  })

  it('reads the service saying it holds more', () => {
    expect(parseAreaTiles({ features: [], properties: { exceededTransferLimit: true } }).more).toBe(true)
    expect(parseAreaTiles({ features: [] }).more).toBe(false)
    expect(() => parseAreaTiles({ error: { message: 'bad' } })).toThrow('LidarBC index: bad')
  })

  it('quotes a project name in the survey count', () => {
    const { body } = surveyPointCloudCountRequest(surveyKey({ year: 2019, oper_name: "O'Neil 2019 " }))
    expect(body.get('where')).toBe("year=2019 AND oper_name='O''Neil 2019'")
  })

  it('pages through every tile and asks only about surveys without point clouds under the area', async () => {
    const sheet = tile(SHEET, { year: 2019, oper_name: 'NDMP Floodplains 2019' })
    const old = tile(SHEET, { year: 2011, oper_name: 'Old survey' })
    const asked: string[] = []
    const fetcher = (async (url: string, init: { body: URLSearchParams }) => {
      const layer = /FeatureServer\/(\d)/.exec(url)![1]
      const where = init.body.get('where')!
      if (init.body.get('returnCountOnly')) {
        asked.push(where)
        return Response.json({ count: where.includes('NDMP') ? 9000 : 0 })
      }
      const features = layer === '6' ? [sheet, old] : []
      return Response.json({ type: 'FeatureCollection', features })
    }) as unknown as typeof fetch
    const index = await readAreaIndex(box(-121.59, 54.001, -121.58, 54.011), fetcher)
    expect(index.products.find((p) => p.productId === 'dem20000')?.tiles).toHaveLength(2)
    expect(index.pointCloudsElsewhere).toEqual({ '2019|NDMP Floodplains 2019': true, '2011|Old survey': false })
    expect(asked).toHaveLength(2)
  })
})

describe('what an area can hold', () => {
  const survey = { year: 2019, oper_name: 'NDMP Floodplains 2019' }
  const sheet = tile(SHEET, survey)
  const pointCloud = tile(SW_SQUARE, survey)

  it('limits a sheet to its survey’s point-cloud tiles', () => {
    const coverage = areaCoverage(SHEET, {
      products: [
        { productId: 'pointcloud', tiles: [pointCloud], truncated: false },
        { productId: 'dem20000', tiles: [sheet], truncated: false },
      ],
      pointCloudsElsewhere: {},
    })
    const dem = coverage.products.find((p) => p.productId === 'dem20000')!
    expect(dem.listedShare).toBeCloseTo(1, 3)
    // One of the sheet's 64 squares.
    expect(dem.possibleShare).toBeCloseTo(1 / 64, 2)
    const sheetRow = coverage.tiles.find((t) => t.productId === 'dem20000')!
    expect(sheetRow.withPointClouds).toBeCloseTo(1 / 64, 2)
    expect(sheetRow.verdict).toBe('partial')
    expect(coverage.surveys[0].pointCloudShare).toBeCloseTo(1 / 64, 2)
  })

  it('calls a sheet likely empty where its survey has point clouds elsewhere only', () => {
    const block = box(-121.5, 54.05, -121.49, 54.06)
    const coverage = areaCoverage(block, {
      products: [{ productId: 'dem20000', tiles: [sheet], truncated: false }],
      pointCloudsElsewhere: { [surveyKey(survey)]: true },
    })
    expect(coverage.tiles[0].verdict).toBe('likely-empty')
    expect(coverage.products[0].listedShare).toBeCloseTo(1, 3)
    expect(coverage.products[0].possibleShare).toBe(0)
  })

  it('measures one block of several against the index read for all of them', () => {
    // The 2019 survey's points lie under another block, none under this one.
    const coverage = areaCoverage(box(-121.5, 54.05, -121.49, 54.06), {
      products: [
        { productId: 'pointcloud', tiles: [pointCloud], truncated: false },
        { productId: 'dem20000', tiles: [sheet], truncated: false },
      ],
      pointCloudsElsewhere: {},
    })
    expect(coverage.tiles.find((t) => t.productId === 'dem20000')?.verdict).toBe('likely-empty')
  })

  it('cannot check a survey with no point clouds in the index', () => {
    const coverage = areaCoverage(box(-121.5, 54.05, -121.49, 54.06), {
      products: [{ productId: 'dem20000', tiles: [sheet], truncated: false }],
      pointCloudsElsewhere: { [surveyKey(survey)]: false },
    })
    expect(coverage.tiles[0].verdict).toBe('unknown')
    expect(coverage.products[0].possibleShare).toBeCloseTo(1, 3)
    expect(coverage.products[0].uncheckedShare).toBeCloseTo(1, 3)
    expect(coverage.surveys[0].checkable).toBe(false)
  })

  it('leaves out tiles that only touch the area', () => {
    const coverage = areaCoverage(box(-121.575, 54.0125, -121.55, 54.025), {
      products: [{ productId: 'pointcloud', tiles: [pointCloud], truncated: false }],
      pointCloudsElsewhere: {},
    })
    expect(coverage.tiles).toHaveLength(0)
  })

  it('reads a picked tile’s evidence by its own survey', async () => {
    const fetcher = (async (_url: string, init: { body: URLSearchParams }) => {
      expect(init.body.get('where')).toBe("year=2019 AND oper_name='NDMP Floodplains 2019'")
      return Response.json({ type: 'FeatureCollection', features: [pointCloud] })
    }) as unknown as typeof fetch
    const evidence = await readTileEvidence(sheet, fetcher)
    expect(evidence.pointClouds).toHaveLength(1)
    expect(evidence.pointCloudsElsewhere).toBe(true)
  })

  it('names the verdicts', () => {
    expect(verdictFor(null, true)).toBe('listed')
    expect(verdictFor(null, false)).toBe('unknown')
    expect(verdictFor(0.0005, false)).toBe('likely-empty')
    expect(verdictFor(0.01, false)).toBe('partial')
    expect(verdictFor(0.5, false)).toBe('partial')
    expect(verdictFor(0.99, false)).toBe('covered')
  })
})

/** A north-up Float32 DEM in NAD83(CSRS) / UTM 10N, the way LidarBC writes them. */
async function utmDem(
  name: string,
  corner: [number, number],
  width: number,
  height: number,
  value: (col: number, row: number) => number | null,
) {
  const count = width * height
  const header = writeArrayBuffer(new Uint8Array(count), {
    width,
    height,
    BitsPerSample: [32],
    SampleFormat: [3],
    SamplesPerPixel: [1],
    StripByteCounts: [count * 4],
    ModelPixelScale: [1, 1, 0],
    ModelTiepoint: [0, 0, 0, corner[0], corner[1], 0],
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 3157,
    ProjLinearUnitsGeoKey: 9001,
    GeoKeyDirectory: [1, 1, 0, 4, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3157, 3076, 0, 1, 9001],
    GDAL_NODATA: '-32767',
  }) as ArrayBuffer
  const offset = (await (await fromArrayBuffer(header)).getImage()).fileDirectory.StripOffsets[0]
  const bytes = new Uint8Array(offset + count * 4)
  bytes.set(new Uint8Array(header))
  const view = new DataView(bytes.buffer)
  const littleEndian = view.getUint16(0) === 0x4949
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++)
      view.setFloat32(offset + (row * width + col) * 4, value(col, row) ?? -32767, littleEndian)
  return Object.assign(new Blob([bytes]), { name })
}

describe('measuring downloaded files', () => {
  const utm = proj4(projectedCrsDefinition(3157)!)
  /** A UTM box as a lon/lat polygon. */
  const utmBox = (west: number, south: number, east: number, north: number): Polygon => ({
    type: 'Polygon',
    coordinates: [
      (
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ] as [number, number][]
      ).map((p) => utm.inverse(p) as [number, number]),
    ],
  })

  it('samples only inside the area', () => {
    const grid = sampleGrid(utmBox(595000, 5994800, 595200, 5995000))
    // About 200 × 200 m at 1 m.
    expect(grid.inside).toBeGreaterThan(38_000)
    expect(grid.inside).toBeLessThan(42_000)
    expect(grid.spacing).toBe(1)
  })

  it('finds a sheet empty but for its corner, and a file that is not there', async () => {
    // 200 × 200 m with elevations only in its south-west quarter.
    const sheet = await utmDem('sheet.tif', [595000, 5995000], 200, 200, (c, r) => (c < 100 && r >= 100 ? 700 : null))
    const result = await measureDemFiles([sheet], utmBox(595000, 5994800, 595200, 5995000))
    expect(result.elevationShare).toBeCloseTo(0.25, 1)
    expect(result.emptyShare).toBeCloseTo(0.75, 1)
    expect(result.files[0].extentShare).toBeGreaterThan(0.97)
    expect(result.grid.state.filter((s) => s === SAMPLE.elevation).length).toBeGreaterThan(0)

    // Half the area lies past the file's east edge.
    const wider = await measureDemFiles([sheet], utmBox(595000, 5994800, 595400, 5995000))
    expect(wider.noFileShare).toBeCloseTo(0.5, 1)
    expect(wider.elevationShare).toBeCloseTo(0.125, 1)
  })

  it('reports a file it cannot read and measures the rest', async () => {
    const junk = Object.assign(new Blob([new Uint8Array(16)]), { name: 'junk.tif' })
    const good = await utmDem('good.tif', [595000, 5995000], 50, 50, () => 700)
    const result = await measureDemFiles([junk, good], utmBox(595010, 5994960, 595040, 5994990))
    expect(result.files[0].error).toMatch(/^Not read/)
    expect(result.elevationShare).toBeCloseTo(1, 2)
  })
})

describe('measuring a downloaded point cloud', () => {
  const utm = proj4(projectedCrsDefinition(3157)!)
  const block: Polygon = {
    type: 'Polygon',
    coordinates: [
      (
        [
          [595000, 5994800],
          [595200, 5994800],
          [595200, 5995000],
          [595000, 5995000],
          [595000, 5994800],
        ] as [number, number][]
      ).map((p) => utm.inverse(p) as [number, number]),
    ],
  }
  // Points every metre over the west half of the block, from a tile that spans all of it.
  function returns(dx = 0) {
    const grid = pointCells([594800, 5994700, 595300, 5995100])
    const cells = emptyCells(grid)
    for (let x = 595000.5; x < 595100; x += 1)
      for (let y = 5994800.5; y < 5995000; y += 1) {
        const i = pointCell(grid, x + dx, y)
        cells[i >> 3] |= 1 << (i & 7)
      }
    return { grid, cells, epsg: 3157 }
  }
  const laz = Object.assign(new Blob(['LASF']), { name: 'tile.laz' })

  it('counts the samples with a point near them, through the reader passed in', async () => {
    const progress: number[] = []
    const result = await measureDemFiles([laz], block, {
      onProgress: (value) => progress.push(value),
      readPoints: async (_, __, report) => {
        report(0.3)
        report(0.75)
        return returns()
      },
    })
    expect(progress).toEqual([0.3, 0.75, 1])
    expect(result.elevationShare).toBeCloseTo(0.5, 1)
    expect(result.emptyShare).toBeCloseTo(0.5, 1)
    expect(result.files[0].extentShare).toBeCloseTo(1, 2)
  })

  it('finds zero coverage inside the block when returns are elsewhere within overlapping file bounds', async () => {
    const result = await measureDemFiles([laz], block, { readPoints: async () => returns(-150) })
    expect(result.files[0].extentShare).toBeCloseTo(1, 2)
    expect(result.files[0].elevationShare).toBe(0)
  })

  it('says a point cloud was not read when no reader is given', async () => {
    const result = await measureDemFiles([laz], block)
    expect(result.files[0].error).toMatch(/^Not read: point clouds/)
  })
})
