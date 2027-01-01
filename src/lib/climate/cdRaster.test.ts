import { describe, expect, it } from 'vitest'
import {
  areaBounds,
  areaMeanSeries,
  bandYears,
  cellsInArea,
  inArea,
  readAreaSeries,
  windowFor,
  type CdGrid,
} from './cdRaster'

const square = (w: number, s: number, e: number, n: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
})

// A 4 × 3 grid of 0.1° cells from (-120.0, 50.3) down to (-119.6, 50.0); band b's cell i holds b * 100 + i.
const grid = (years = [2000, 2001]): CdGrid => ({
  width: 4,
  height: 3,
  originX: -120,
  originY: 50.3,
  resX: 0.1,
  resY: -0.1,
  years,
  band: (b) => Array.from({ length: 12 }, (_, i) => b * 100 + i),
})

describe('cd raster extraction', () => {
  it('reads band years from GDAL metadata, and refuses a band without one', () => {
    const meta =
      '<GDALMetadata><Item name="DESCRIPTION" sample="0" role="description">1950</Item><Item name="DESCRIPTION" sample="1" role="description">1951</Item></GDALMetadata>'
    expect(bandYears(meta, 2)).toEqual([1950, 1951])
    expect(() => bandYears(meta, 3)).toThrow()
  })

  it('tests points against polygons with holes and multipolygons', () => {
    const holed: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [...square(0, 0, 10, 10).coordinates, ...square(4, 4, 6, 6).coordinates],
    }
    expect(inArea(1, 1, holed)).toBe(true)
    expect(inArea(5, 5, holed)).toBe(false)
    expect(inArea(11, 5, holed)).toBe(false)
    const multi: GeoJSON.MultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [square(0, 0, 1, 1).coordinates, square(5, 5, 6, 6).coordinates],
    }
    expect(inArea(5.5, 5.5, multi)).toBe(true)
    expect(areaBounds(multi)).toEqual([0, 0, 6, 6])
  })

  it('keeps the cells whose centres are inside, as terra::crop(mask = TRUE) does', () => {
    // Covers the centres of columns 1–2 in rows 0–1 (centres -119.85, -119.75; 50.25, 50.15).
    const area = square(-119.9, 50.1, -119.7, 50.3)
    expect(cellsInArea(grid(), area)).toEqual([1, 2, 5, 6])
    const series = areaMeanSeries(grid(), area)
    expect(series).toEqual({ years: [2000, 2001], values: [3.5, 103.5], cells: 4 })
  })

  it('gives no value when the area holds no cell centre', () => {
    const tiny = square(-119.99, 50.21, -119.96, 50.24)
    expect(areaMeanSeries(grid(), tiny)).toEqual({ years: [2000, 2001], values: [null, null], cells: 0 })
  })

  it('skips missing cells and rounds to 4 places', () => {
    const g = { ...grid([2000]), band: () => [1 / 3, NaN, 0, 0, 2 / 3, 0, 0, 0, 0, 0, 0, 0] }
    expect(areaMeanSeries(g, square(-120, 50.1, -119.8, 50.3)).values).toEqual([0.3333])
  })

  it('snaps the read window outward and clamps it to the grid', () => {
    const full = { width: 261, height: 121, originX: -140.05, originY: 60.05, resX: 0.1, resY: -0.1 }
    expect(windowFor([-117.02, 49.31, -116.48, 50.07], full)).toEqual([230, 99, 236, 108])
    expect(windowFor([-150, 40, -100, 70], full)).toEqual([0, 0, 261, 121])
  })

  it('reads only the window it needs from the image', async () => {
    const windows: number[][] = []
    const image = {
      getWidth: () => 4,
      getHeight: () => 3,
      getSamplesPerPixel: () => 1,
      getOrigin: () => [-120, 50.3],
      getResolution: () => [0.1, -0.1],
      fileDirectory: { GDAL_METADATA: '<Item name="DESCRIPTION" sample="0">2020</Item>' },
      readRasters: async ({ window }: { window: number[] }) => {
        windows.push(window)
        return [[1, 2, 5, 6]]
      },
    }
    const series = await readAreaSeries(image, square(-119.9, 50.1, -119.7, 50.3))
    expect(windows).toEqual([[1, 0, 3, 2]])
    expect(series).toEqual({ years: [2020], values: [3.5], cells: 4 })
  })
})
