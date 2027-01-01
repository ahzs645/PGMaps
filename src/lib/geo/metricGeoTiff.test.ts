import { expect, it } from 'vitest'
import { openGeoTiffModule } from '../geotiff/geotiffModule'
import { encodeMetricGeoTiff } from './metricGeoTiff'

const grid = { width: 257, height: 2, originX: 510000, originY: 5980000, cellSize: 5, crs: 'EPSG:32610' }

it('keeps Float64 observations, Unicode metadata and NaN gaps across tile edges', async () => {
  const values = new Array<number | null>(grid.width * grid.height).fill(null)
  values[255] = 0
  values[256] = -9999
  values[257] = 26.12345678901234
  const description = { name: '水温 (°C)', units: 'm³/s' }
  const file = encodeMetricGeoTiff(grid, values, JSON.stringify(description), Number.NaN)
  const { fromArrayBuffer } = await openGeoTiffModule()
  const image = await (await fromArrayBuffer(file)).getImage()
  expect(image.isTiled).toBe(true)
  expect(image.getBoundingBox()).toEqual([510000, 5979990, 511285, 5980000])
  expect(image.getGDALNoData()).toBeNaN()
  expect(JSON.parse(String(image.fileDirectory.ImageDescription).replace(/\0$/, ''))).toEqual(description)
  const band = await image.readRasters({ interleave: true })
  if (!(band instanceof Float64Array)) throw Error('Expected an interleaved Float64 band')
  expect(Array.from(band)).toEqual(values.map((value) => value ?? Number.NaN))
})

it('rejects malformed dimensions even when their product equals the number of values', () => {
  expect(() => encodeMetricGeoTiff({ ...grid, width: 0.5 }, [1], '{}', Number.NaN)).toThrow(/match a grid/)
  expect(() => encodeMetricGeoTiff({ ...grid, width: 1, cellSize: 0 }, [1, 2], '{}', Number.NaN)).toThrow(/cell size/)
})
