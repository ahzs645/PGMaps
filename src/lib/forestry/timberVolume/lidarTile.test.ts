/**
 * A LiDAR volume surface in the province's own grid (EPSG:3153, NAD83(CSRS) BC Albers, 20 m), made
 * from FAIB's canopy-structure metrics for tile 093B030122 with the plot-calibrated model in
 * `docs/forestry-timber-volume-validation.md`. Read as a picked file, it must give rasterio's total.
 */
import { readFileSync } from 'node:fs'
import { fromArrayBuffer } from 'geotiff'
import { describe, expect, it } from 'vitest'
import type { Shape } from '@/lib/geo/albersOverlay'
import { readSourceWindows, type ReadDeps } from '@/lib/rasterSources/read'
import type { RasterSource } from '@/lib/rasterSources/types'
import { rasterEstimate } from './rasterArea'

const tile = JSON.parse(readFileSync(new URL('./fixtures/lidar-tile-093B030122.json', import.meta.url), 'utf8'))
const bytes = readFileSync(new URL('./fixtures/lidar-volume-093B030122.tif', import.meta.url))
const file = Object.assign(new Blob([bytes]), { name: 'lidar-volume-093B030122.tif' })
const source: RasterSource = {
  id: 'test',
  label: 'LiDAR volume',
  theme: 'other',
  detail: '',
  page: 'https://example.org/',
  credit: '',
  licence: '',
  access: { kind: 'files' },
  values: { unit: 'm³/ha', type: 'float32' },
  style: { kind: 'classes', classes: [] },
} as unknown as RasterSource
const deps: ReadDeps = {
  fetch: async () => new Response('{}'),
  openUrl: async () => null,
  openFile: async (f) => fromArrayBuffer(await f.arrayBuffer()) as never,
  decodeLerc: async () => {
    throw Error('none')
  },
}

describe('a LiDAR volume GeoTIFF in BC Albers (CSRS)', () => {
  it('reads on its own 20 m grid and sums as rasterio does', async () => {
    const shape = tile as Shape
    const [w, s, e, n] = shape.type === 'Polygon' ? bounds(shape.coordinates[0]) : [0, 0, 0, 0]
    const windows = await readSourceWindows(source, [w, s, e, n], { maxCells: 1e6, files: [file] }, deps)
    expect(windows[0].epsg).toBe(3153)
    const estimate = rasterEstimate(windows, shape, {
      methodId: 'bc_evri_lefi_volume_import',
      label: 'LiDAR',
      quantity: 'net-inventory',
      definition: '',
      evidence: 'imported',
      source: '',
      nodata: [-9999],
    })
    // rasterio, cell centres inside the same polygon: 45,050 m³ over 240.52 ha.
    expect(estimate.totalM3!).toBeCloseTo(45_050, -1)
    expect(estimate.supportedHa).toBeCloseTo(240.52, 0)
  })
})

function bounds(ring: number[][]) {
  const xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const
}
