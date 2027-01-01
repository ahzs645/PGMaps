import { describe, expect, it } from 'vitest'
import { importedGrid, measureOf } from './carried'
import type { RasterLayer } from './imports/types'

describe('measureOf', () => {
  it.each([
    ['height-1m.tif', 0, 42, { quantity: 'height', unit: 'm' }],
    ['bc_093g_chm1m.tif', 0, 60, { quantity: 'height', unit: 'm' }],
    ['dtm-1m.tif', 580, 700, { quantity: 'elevation', unit: 'm' }],
    ['slope_pct.tif', 0, 180, { quantity: 'slope', unit: '%' }],
    ['slope-deg.tif', 0, 70, { quantity: 'slope', unit: '°' }],
    ['canopy-cover.tif', 0, 100, { quantity: 'cover', unit: '%' }],
    // In feet, or not a height at all: no unit is better than a wrong one.
    ['canopy_height.tif', 0, 160, {}],
    ['classes.tif', 1, 9, {}],
  ])('reads %s from its name and its values', (name, low, high, measure) => {
    expect(measureOf(name, low, high)).toEqual(measure)
  })
})

it('an imported raster goes along with its own cells and coordinates', async () => {
  const layer = {
    ...{ id: 'r1', name: 'dtm-1m.tif', kind: 'raster', opacity: 0.8, source: { crs: 'EPSG:3157' } },
    ...{ width: 2, height: 2, nativeBounds: [512000, 5970000, 512020, 5970020], noData: -9999 },
    ...{ values: Float64Array.of(600, 601, -9999, 603), minimum: 600, maximum: 603 },
  } as unknown as RasterLayer
  const grid = importedGrid(layer)
  expect(grid).toMatchObject({ label: 'dtm-1m', cell: [10, 10], quantity: 'elevation', layers: ['import-r1-raster'] })
  expect(grid.native).toEqual({ epsg: 3157, bounds: layer.nativeBounds })
  const { values, noData } = await grid.read({ left: 0, top: 0, width: 2, height: 2, every: 1 })
  expect([values[3], noData]).toEqual([603, -9999])
  const confidence = importedGrid({ ...layer, lidarProduct: 'confidence', name: 'ground-confidence.tif' })
  expect(confidence.quantity).toBeUndefined()
  expect(confidence.style).toMatchObject({
    kind: 'categories',
    categories: [
      { value: 1, label: 'Measured' },
      { value: 2, label: 'Interpolated' },
      { value: 3, label: 'Missing' },
    ],
  })
})
