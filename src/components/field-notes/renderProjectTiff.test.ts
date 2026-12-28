import { expect, it } from 'vitest'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { writeGeoTiff, type GeoTiffBand } from '@/lib/geotiff/writeGeoTiff'
import { readTiffGrid } from './readTiffGrid'

// Exercise the shared reader with real TIFF tags before a WebView or browser allocates a canvas.
async function prepare(overrides: Partial<GeoTiffBand>, signal = new AbortController().signal) {
  const bytes = writeGeoTiff(
    {
      width: 256,
      height: 256,
      west: -122.76,
      north: 53.92,
      cellX: 0.00005,
      cellY: 0.00005,
      epsg: 4326,
      values: new Uint8Array(256 * 256),
      ...overrides,
    },
    { codec: 'deflate' },
  )
  const reader = await openGeoTiffModule()
  const file = await reader.fromArrayBuffer(bytes.slice().buffer)
  try {
    return await readTiffGrid(file, signal)
  } finally {
    await file.close()
  }
}

it('keeps scaled heights and holes in a CSRS UTM DEM', async () => {
  const values = new Int16Array(256 * 256).fill(20)
  values.set([-32767, 30, -20])
  const { grid, cells } = await prepare({
    values,
    nodata: -32767,
    unit: 'metre',
    scale: 0.5,
    offset: 3,
    epsg: 3157,
    west: 512000,
    north: 5971700,
    cellX: 1,
    cellY: 1,
  })
  expect(grid).toMatchObject({ min: -7, max: 18, missing: 1, unit: 'm', epsg: 3157, reduced: false })
  expect(Array.from(cells!.slice(0, 4))).toEqual([NaN, 18, -7, 13])
})
it('preserves unknown units and rejects entirely empty coverage', async () => {
  const values = new Float32Array(256 * 256).fill(NaN)
  await expect(prepare({ values })).rejects.toThrow(/no usable pixels/)
  values[0] = 0
  expect((await prepare({ values })).grid).toMatchObject({ min: 0, max: 0, missing: 65535, unit: '' })
})
it('rejects unsupported coordinates and tiny maps and resamples a curved image', async () => {
  await expect(prepare({ epsg: 9999 })).rejects.toThrow(/BC Albers/)
  await expect(prepare({ width: 120 })).rejects.toThrow(/128/)
  const { geometry, pixels } = await prepare({ cellY: 0.01 })
  expect(geometry.errorM).toBeLessThanOrEqual(3)
  expect(geometry.index(128, 128)).not.toBe(128 * 256 + 128)
  expect(pixels?.length).toBe(256 * 256 * 4)
})

it('stops a cancelled map before reading pixels', async () => {
  const controller = new AbortController()
  controller.abort(new Error('Cancelled'))
  await expect(prepare({}, controller.signal)).rejects.toThrow('Cancelled')
})
