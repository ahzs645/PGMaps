import { describe, expect, it } from 'vitest'
import { fromArrayBuffer, writeArrayBuffer, type GeoTIFF } from 'geotiff'
import {
  GEM15_BASE,
  GEM15_VERTICAL_REFERENCE,
  bufferedRing,
  gem15Cell,
  gem15CellsFor,
  gem15ZoneEpsg,
  readGem15Window,
} from './gem15Dem'
import { roadProjection } from './terrain'
import type { Coordinate } from './types'

describe('GEM-15 cell names', () => {
  it('names a cell by its west and south edges, as the STAC catalogue does', () => {
    // Read from the catalogue on 7 December 2026: p50_m130/wm123s53 covers 123–122° W, 53–54° N.
    expect(gem15Cell(-123, 53)).toEqual({
      id: 'wm123s53',
      group: 'p50_m130',
      west: -123,
      south: 53,
      dtmUrl: `${GEM15_BASE}/p50_m130/wm123s53/dtm/zall/mosaic.tif`,
    })
    // And the other hemispheres' spelling: p50_p10/w10s50, m10_m70/wm61sm1, p0_m60/wm51s0.
    expect(gem15Cell(10, 50)).toMatchObject({ id: 'w10s50', group: 'p50_p10' })
    expect(gem15Cell(-61, -1)).toMatchObject({ id: 'wm61sm1', group: 'm10_m70' })
    expect(gem15Cell(-51, 0)).toMatchObject({ id: 'wm51s0', group: 'p0_m60' })
    expect(gem15Cell(-62, -10)).toMatchObject({ id: 'wm62sm10', group: 'm10_m70' })
  })

  it('lists the cells under an area, the centre first, and stops at a cell edge', () => {
    const ring: Coordinate[] = [
      [-122.9, 53.2],
      [-121.8, 53.2],
      [-121.8, 53.4],
      [-122.9, 53.4],
    ]
    // Its centre, 122.35° W, is in the western cell.
    expect(gem15CellsFor(ring).map((c) => c.id)).toEqual(['wm123s53', 'wm122s53'])
    // An area ending exactly on 122° W stays in one cell.
    expect(gem15CellsFor(ring.map(([x, y]) => [Math.min(x, -122), y] as Coordinate)).map((c) => c.id)).toEqual([
      'wm123s53',
    ])
  })

  it('widens an area by its buffer and finds the UTM zone GEM-15 projects it in', () => {
    const ring = bufferedRing({ coordinates: [[-122.5, 53.5]], bufferM: 1000 })
    const lats = ring.map((c) => c[1])
    expect(Math.max(...lats) - Math.min(...lats)).toBeGreaterThan(2000 / 111_320)
    expect(gem15ZoneEpsg([-122.5, 53.5])).toBe(32610)
    expect(gem15ZoneEpsg([-119.5, 53.5])).toBe(32611)
    expect(gem15ZoneEpsg([-60.5, -1.5])).toBe(32720)
  })
})

/** A north-up Float32 15 m DTM in WGS84 UTM, NaN for no data, as GEM-15 writes them. */
async function gemTile(
  epsg: number,
  corner: [number, number],
  width: number,
  height: number,
  value: (col: number, row: number) => number,
): Promise<GeoTIFF> {
  const count = width * height
  const header = writeArrayBuffer(new Uint8Array(count), {
    width,
    height,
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
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++)
      view.setFloat32(offset + (row * width + col) * 4, value(col, row), littleEndian)
  return fromArrayBuffer(bytes.buffer)
}

const zone10 = roadProjection(32610)
const centre = zone10.forward([-122.5, 53.5]) as [number, number]
/** A 600 m square area round the centre, in lon/lat. */
const area = {
  bufferM: 0,
  coordinates: (
    [
      [centre[0] - 300, centre[1] + 300],
      [centre[0] + 300, centre[1] + 300],
      [centre[0] + 300, centre[1] - 300],
      [centre[0] - 300, centre[1] - 300],
    ] as [number, number][]
  ).map((p) => zone10.inverse(p) as Coordinate),
}
// A 1,500 m tile on GEM-15's 15 m grid, holding the area.
const tileCorner: [number, number] = [Math.floor((centre[0] - 750) / 15) * 15, Math.ceil((centre[1] + 750) / 15) * 15]

describe('reading GEM-15 into the project', () => {
  it('reads the area at native 15 m cells and names the source, its datum and its record', async () => {
    const tile = await gemTile(32610, tileCorner, 100, 100, (col, row) => (col < 10 ? NaN : 700 + col + row / 1000))
    const asked: string[] = []
    const loaded = await readGem15Window(area, async (url) => {
      asked.push(url)
      return url.includes('wm123s53') ? tile : null
    })
    expect(asked).toEqual([`${GEM15_BASE}/p50_m130/wm123s53/dtm/zall/mosaic.tif`])
    const { metadata } = loaded
    const raster = metadata.raster!
    expect(raster.epsg).toBe(32610)
    expect(raster.pixelSize).toEqual([15, -15])
    expect(metadata.verticalReference).toBe(GEM15_VERTICAL_REFERENCE)
    expect(raster.name).toContain('GEM-15')
    expect(loaded.coveragePercent).toBe(100)
    expect(loaded.missing).toEqual([])
    expect(loaded.otherZone).toEqual([])
    // Cell centres on the tile's grid: nothing resampled.
    const col = Math.round((raster.origin[0] - 7.5 - tileCorner[0]) / 15)
    const row = Math.round((tileCorner[1] - (raster.origin[1] + 7.5)) / 15)
    expect(raster.values[0]).toBeCloseTo(700 + col + row / 1000, 3)
    expect(metadata.preparation?.parameters?.sourceIdentity).toBe('SHA-256 of each file URL')
    expect(metadata.preparation?.method).toContain('This dataset is produced by Google')
  })

  it('refuses an area with no published cell and leaves the terrain alone', async () => {
    await expect(readGem15Window(area, async () => null)).rejects.toThrow(/publishes no terrain/)
  })

  it('reads only the centre zone where the cells under an area cross into another', async () => {
    const inZone = await gemTile(32610, tileCorner, 100, 100, () => 650)
    const zone11 = roadProjection(32611)
    const across = zone11.forward([-120.5, 53.5]) as [number, number]
    const otherTile = await gemTile(
      32611,
      [Math.floor(across[0] / 15) * 15, Math.ceil(across[1] / 15) * 15],
      4,
      4,
      () => 1,
    )
    // An area over 123–118° W crosses five cells and is refused before anything is read.
    const wide = { bufferM: 0, coordinates: [area.coordinates[0], [-118.5, 53.5] as Coordinate, area.coordinates[2]] }
    await expect(readGem15Window(wide, async () => inZone)).rejects.toThrow(/at most 4/)
    const near = {
      bufferM: 0,
      coordinates: [area.coordinates[0], [-121.95, 53.49] as Coordinate, area.coordinates[2], area.coordinates[3]],
    }
    // The neighbour stands in for a cell projected in the next zone (here a 32611 file).
    const loaded = await readGem15Window(near, async (url) => (url.includes('wm122s53') ? otherTile : inZone))
    expect(loaded.otherZone).toEqual(['wm122s53'])
    expect(loaded.metadata.raster!.epsg).toBe(32610)
  })
})
