import { describe, expect, it } from 'vitest'
import { writeGeoTiff } from '@/lib/geotiff/writeGeoTiff'
import { formatFor } from '@/lib/geotiff/tiffFormats'
import { crsProjection } from '@/lib/rasterSources/window'
import { fileHeights, openGroundFile } from './groundFile'
import { TILE, tileAt } from './groundTile'

// One kilometre by Wansa in UTM 10, rising 1 m every 10 m eastward, empty in its south half.
const [WEST, NORTH, SIDE] = [541_000, 5_982_000, 1000]
async function sheet(over: { epsg?: number; cell?: number } = {}) {
  const cell = over.cell ?? 1
  const bytes = await writeGeoTiff(
    {
      width: SIDE,
      height: SIDE,
      values: Float32Array.from({ length: SIDE * SIDE }, (_, i) =>
        Math.floor(i / SIDE) < SIDE / 2 ? 700 + (i % SIDE) / 10 : -32767,
      ),
      west: WEST,
      north: NORTH,
      cellX: cell,
      cellY: cell,
      epsg: over.epsg ?? 3157,
      nodata: -32767,
      description: 'test',
      unit: 'm',
    },
    formatFor('elevation', 'none'),
  )
  return new Blob([bytes as Uint8Array<ArrayBuffer>])
}

describe('an added LiDAR file', () => {
  it('puts its heights on the map’s cells, and nothing where it has none', async () => {
    const file = await openGroundFile(await sheet(), 'a.tif')
    expect(file.cellM).toBe(1)
    const lookup = async (east: number, north: number) => {
      const [lng, lat] = crsProjection(3157).inverse([east, north])
      const [x, y] = tileAt(lng, lat, 15)
      const heights = await fileHeights(file, 15, Math.floor(x), Math.floor(y))
      return heights?.[Math.floor((y % 1) * TILE) * TILE + Math.floor((x % 1) * TILE)]
    }
    // A cell is about 2.8 m here, so within 3 m of the place: 0.3 m of height.
    expect(await lookup(WEST + 400, NORTH - 200)).toBeCloseTo(740, 0)
    expect(await lookup(WEST + 400, NORTH - 800)).toBeNaN()
  })

  it('says why a file cannot be used', async () => {
    await expect(openGroundFile(new Blob(['not a tiff at all']), 'a.tif')).rejects.toThrow('not a GeoTIFF')
    await expect(openGroundFile(await sheet({ cell: 25 }), 'a.tif')).rejects.toThrow('25 m cells')
  })
})
