import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { writeGeoTiff, type GeoTiffBand } from '@/lib/geotiff/writeGeoTiff'
import { chooseOutlet, toolkitDirections } from '@/lib/lidar/whiteboxTerrain'
import { analyzeTerrain, basinHypsometry } from './analysis'
import { readTerrain } from './readTerrain'

const toImage = async (bytes: Uint8Array) =>
  (await (await openGeoTiffModule()).fromArrayBuffer(bytes.slice().buffer)).getImage()
const gradient = Float32Array.from({ length: 64 * 64 }, (_, i) =>
  i === 0 ? NaN : 300 - (i % 64) - 2 * Math.floor(i / 64),
)
const dem = (changes: Partial<GeoTiffBand> = {}) =>
  toImage(
    writeGeoTiff(
      {
        width: 64,
        height: 64,
        west: 516000,
        north: 5980000,
        cellX: 2,
        cellY: 2,
        epsg: 3157,
        verticalEpsg: 6647,
        nodata: NaN,
        values: gradient,
        ...changes,
      },
      { codec: 'deflate' },
    ),
  )
const source = { name: 'ground.tif', bytes: 0, whiteboxVersion: 'test' }
const wasm = Uint8Array.from(
  readFileSync(join(dirname(createRequire(import.meta.url).resolve('whitebox-wasm')), 'whitebox-cli.wasm')),
)

describe('LiDAR terrain and watersheds', () => {
  it('limits hypsometry to contributing terrain and counts tied peaks', () => {
    const grid = {
      origin: [0, 0] as [number, number],
      width: 3,
      height: 2,
      cellM: 2,
      values: new Float64Array([99, 2, 3, 4, 4, NaN]),
    }
    const rows = basinHypsometry(grid, new Uint8Array([0, 1, 1, 1, 1, 0]))
    expect(rows[0]).toEqual({ elevationM: 2, cells: 4, areaHa: 0.0016 })
    expect(rows[10]).toEqual({ elevationM: 3, cells: 3, areaHa: 0.0012 })
    expect(rows[20]).toEqual({ elevationM: 4, cells: 2, areaHa: 0.0008 })
    expect(basinHypsometry(grid, new Uint8Array([0, 0, 0, 1, 1, 0]))).toEqual([rows[20]])
    expect(() => basinHypsometry(grid, new Uint8Array(6).fill(1))).toThrow(/missing elevation/)
  })
  it('checks the original grid and preserves gaps and unsupported outlets', async () => {
    const { grid, info } = await readTerrain(await dem(), false, null)
    expect(info.valid).toBe(4095)
    expect(grid.origin).toEqual([516001, 5979999])
    expect(grid.values[0]).toBeNaN()
    expect(() => chooseOutlet(grid, grid.values, grid.origin)).toThrow(/valid ground/)
    expect(() => chooseOutlet(grid, grid.values, [0, 0])).toThrow(/valid ground/)
    await expect(readTerrain(await dem({ cellY: 1 }), false, null)).rejects.toThrow(/square/)
    await expect(readTerrain(await dem({ cellX: 6, cellY: 6 }), false, null)).rejects.toThrow(/5 m/)
    await expect(readTerrain(await dem({ width: 4 }), false, null)).rejects.toThrow(/five rows/)
    await expect(readTerrain(await dem({ epsg: 4326 }), false, null)).rejects.toThrow(/projected/)
    await expect(readTerrain(await dem({ unit: 'ft' }), false, null)).rejects.toThrow(/metres/)
    await expect(readTerrain(await dem({ description: 'Canopy height' }), false, null)).rejects.toThrow(/bare-earth/)
    for (const description of ['CHM', 'Terrain confidence', 'Ground support'])
      await expect(readTerrain(await dem({ description }), false, null)).rejects.toThrow(/bare-earth/)
    expect((await readTerrain(await dem({ description: 'BEM' }), false, null)).info.valid).toBeGreaterThan(0)
    await expect(readTerrain(await dem({ values: new Float32Array(4096).fill(NaN) }), false, null)).rejects.toThrow(
      /no ground/,
    )
  })

  it('matches decimal NoData at the native precision before applying scale and offset', async () => {
    for (const Cells of [Float32Array, Float64Array]) {
      const values = new Cells(64 * 64).fill(100)
      values[0] = -9999.9
      const image = await dem({ values, nodata: -9999.9, scale: 0.5, offset: 7 })
      const { grid, info } = await readTerrain(image, false, null)
      expect(info.nodata).toBe(values[0])
      expect(info.valid).toBe(values.length - 1)
      expect(grid.values[0]).toBeNaN()
      expect(grid.values[1]).toBe(57)
    }
  })

  it('translates Whitebox D8 directions from NE clockwise into GeoToolkit including outlets and gaps', () => {
    const values = new Float64Array(10)
    values[9] = NaN
    expect([...toolkitDirections([1, 2, 4, 8, 16, 32, 64, 128, 0, NaN], values)]).toEqual([
      7, 0, 1, 2, 3, 4, 5, 6, -1, -2,
    ])
  })

  it('reads a bounded native window near the outlet and applies band scale and offset', async () => {
    const source = await dem({
      width: 9000,
      height: 5,
      values: new Uint16Array(45000).fill(9),
      nodata: 65535,
      scale: 0.5,
      offset: 8,
    })
    await expect(readTerrain(source, false, null)).rejects.toThrow(/cropped window/)
    const { grid, info } = await readTerrain(source, true, [533999, 5979999])
    expect(info).toMatchObject({ width: 2048, height: 5, col: 6952, row: 0, west: 529904, cellM: 2 })
    expect(grid.values[0]).toBe(12.5)
    expect(grid.values.length).toBe(10240)
  })

  it('keeps a below-threshold outlet and returns an empty network on a small DEM', async () => {
    const result = await analyzeTerrain(
      await dem(),
      source,
      { crop: false, thresholdHa: 5, outlet: [516003, 5979999], format: 'deflate' },
      wasm,
      () => {},
    )
    expect(result.drainage?.summary).toMatchObject({ onStream: false, reaches: 0, cells: 1 })
    expect(result.drainage?.summary.outletProjected).toEqual([516003, 5979999])
    expect(result.drainage?.profile.distanceM).toEqual([0])
  }, 120000)

  it('runs all eleven WASM tools and saves lossless projected grids, WGS84 vectors, profile and run record', async () => {
    const result = await analyzeTerrain(
      await dem(),
      source,
      {
        crop: false,
        thresholdHa: 0.5,
        outlet: [516127, 5979873],
        format: 'deflate-predictor',
      },
      wasm,
      () => {},
    )
    const { drainage, archive, log } = result
    expect(log.steps).toHaveLength(11)
    expect(drainage?.summary).toMatchObject({
      thresholdCells: 1250,
      onStream: true,
      touchesGridEdge: true,
      touchesNoData: true,
      cells: 4095,
      truncated: true,
    })
    expect(drainage?.profile.distanceM.length).toBeGreaterThan(1)
    expect(drainage?.summary.outlet[0]).toBeCloseTo(-123, 0)
    const files = unzipSync(archive)
    expect(JSON.parse(strFromU8(files['run.json'])).grid.valid).toBe(4095)
    expect(JSON.parse(strFromU8(files['watershed.geojson'])).properties.cells).toBe(4095)
    expect(JSON.parse(strFromU8(files['streams.geojson'])).features.length).toBeGreaterThan(0)
    expect(strFromU8(files['profile.csv'])).toContain('ground_elevation_m')
    expect(strFromU8(files['hypsometry.csv'])).toContain('area_at_or_above_ha')
    expect(drainage?.summary.hypsometry[0].cells).toBe(4095)
    const output = await toImage(files['dem.tif'])
    expect(output.getOrigin().slice(0, 2)).toEqual([516000, 5980000])
    expect(output.getGeoKeys()).toMatchObject({ ProjectedCSTypeGeoKey: 3157, VerticalCSTypeGeoKey: 6647 })
    const [z] = await output.readRasters({ samples: [0] })
    if (typeof z === 'number') throw Error('Expected a single DEM band.')
    expect([...z]).toEqual([...gradient])
  }, 120000)

  it('can skip all routing tools when only terrain is requested', async () => {
    const result = await analyzeTerrain(
      await dem(),
      source,
      { crop: false, thresholdHa: null, outlet: null, format: 'deflate' },
      wasm,
      () => {},
    )
    expect(result.layers).toHaveLength(6)
    expect(result.drainage).toBeNull()
    expect(result.log.steps).toHaveLength(5)
  }, 120000)
})
