import { describe, expect, it } from 'vitest'
import { fromArrayBuffer, writeArrayBuffer } from 'geotiff'
import { CANOPY_SOURCES, isDrawnSource } from './canopySources'
import { clipCanopyGrid, ethGeoTiffMetadata, CHM_EXPORT_NODATA } from './chmExport'
import {
  ethCell,
  ethCellDeg,
  ethCellLonLat,
  ethExportLevel,
  ethLevelFor,
  ethMercatorTile,
  ethTilesIn,
  readEthWindow,
  ETH_FINEST_DEG,
  ETH_TILE_SIZE,
  type EthTile,
} from './ethTiles'

describe('ETH levels and tiles', () => {
  it('matches the service: level 13 is 0.3″ and each level up doubles', () => {
    expect(ethCellDeg(13)).toBeCloseTo(8.333_333e-5, 10)
    expect(ethCellDeg(10)).toBeCloseTo(6.666_667e-4, 10)
  })

  it('picks the coarsest level no coarser than the map cell', () => {
    expect(ethLevelFor(ETH_FINEST_DEG)).toBe(13)
    expect(ethLevelFor(ETH_FINEST_DEG / 4)).toBe(13)
    expect(ethLevelFor(ETH_FINEST_DEG * 2)).toBe(12)
    expect(ethLevelFor(ETH_FINEST_DEG * 3)).toBe(12)
    expect(ethLevelFor(1)).toBe(0)
  })

  it('finds the Prince George tile the service serves', () => {
    // Fetched on 2 December 2026: level 13, row 1410, column 2685 covers −122.70, 53.90.
    const [col, row] = ethCell(-122.7, 53.9, 13)
    expect(Math.floor(row / ETH_TILE_SIZE)).toBe(1410)
    expect(Math.floor(col / ETH_TILE_SIZE)).toBe(2685)
    const [lon, lat] = ethCellLonLat(Math.floor(col), Math.floor(row), 13)
    expect(lon).toBeLessThanOrEqual(-122.7)
    expect(lat).toBeGreaterThanOrEqual(53.9)
    expect(ethTilesIn([-122.71, 53.89, -122.69, 53.91], 13).length).toBeGreaterThanOrEqual(1)
  })
})

/** A fake service: every cell holds its tile column's last digit plus 10, masked in the tile's first row. */
const fake =
  (calls: string[]) =>
  async (level: number, row: number, col: number): Promise<EthTile> => {
    calls.push(`${level}/${row}/${col}`)
    const pixels = new Uint8Array(ETH_TILE_SIZE * ETH_TILE_SIZE).fill(10 + (col % 10))
    const mask = new Uint8Array(ETH_TILE_SIZE * ETH_TILE_SIZE).fill(1)
    mask.fill(0, 0, ETH_TILE_SIZE)
    return { pixels, mask }
  }

describe('ethMercatorTile', () => {
  it('fills a 512 px map tile from the ETH tiles under it, nearest, and leaves masked cells 0', async () => {
    const calls: string[] = []
    // Zoom 14 round Prince George.
    const x = Math.floor(((-122.7 + 180) / 360) * 2 ** 14)
    const y = Math.floor(
      ((1 - Math.log(Math.tan((53.9 * Math.PI) / 180) + 1 / Math.cos((53.9 * Math.PI) / 180)) / Math.PI) / 2) * 2 ** 14,
    )
    const tile = await ethMercatorTile(14, x, y, fake(calls))
    expect(tile).toHaveLength(512 * 512)
    expect(calls.every((c) => c.startsWith('13/'))).toBe(true)
    const values = new Set(tile)
    for (const v of values) expect(v === 0 || (v >= 10 && v <= 19)).toBe(true)
    expect([...values].some((v) => v >= 10)).toBe(true)
  })
})

describe('readEthWindow and the ETH GeoTIFF', () => {
  it('stitches a window on ETH’s own grid and writes it on EPSG:4326', async () => {
    const bounds: [number, number, number, number] = [-122.72, 53.89, -122.68, 53.91]
    const size = ethExportLevel(bounds, 64_000_000)!
    expect(size.level).toBe(13)
    const window = await readEthWindow(bounds, size.level, fake([]))
    expect(window.width).toBe(size.width)
    const { cells } = clipCanopyGrid(
      {
        width: window.width,
        height: window.height,
        data: window.data,
        cellOf: (lon, lat) => {
          const [c, r] = ethCell(lon, lat, window.level)
          return [c - window.col0, r - window.row0]
        },
        cellSizeM: [5.4, 9.3],
      },
      { type: 'Corridor', line: [[-122.7, 53.9]], bufferM: 30 },
    )
    // A 30 m circle of 5.4 × 9.3 m cells: about 56 cells.
    expect(cells).toBeGreaterThan(40)
    expect(cells).toBeLessThan(75)
    const bytes = writeArrayBuffer(
      window.data,
      ethGeoTiffMetadata({ ...window, cellDeg: ethCellDeg(window.level) }),
    ) as ArrayBuffer
    const image = await (await fromArrayBuffer(bytes)).getImage()
    expect(image.getGeoKeys().GeographicTypeGeoKey).toBe(4326)
    expect(image.getGDALNoData()).toBe(CHM_EXPORT_NODATA)
    const [west, , , north] = image.getBoundingBox()
    const [lon, lat] = ethCellLonLat(window.col0, window.row0, window.level)
    expect(west).toBeCloseTo(lon, 9)
    expect(north).toBeCloseTo(lat, 9)
  })
})

describe('the source catalogue', () => {
  it('draws three sources and says why and how for every other', () => {
    expect(CANOPY_SOURCES.filter((s) => isDrawnSource(s.id)).map((s) => s.id)).toEqual([
      'meta-chm-v2',
      'eth-2020',
      'own-chm',
    ])
    for (const source of CANOPY_SOURCES.filter((s) => !isDrawnSource(s.id))) {
      expect(source.unavailable).toBeTruthy()
      expect(source.instead).toBeTruthy()
    }
  })
})
