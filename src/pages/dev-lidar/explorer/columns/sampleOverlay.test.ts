import { describe, expect, it } from 'vitest'
import type { Cloud } from '../cloud'
import { overlayFrame, sampleOverlay } from './sampleOverlay'

function survey(nazko = false) {
  const width = nazko ? 201 : 159,
    side = nazko ? 101 : 80,
    plane = width * width
  const terrain = Array<number | null>(side * side).fill(0)
  terrain[0] = -0.25
  terrain[1] = 0.25
  terrain[2] = null
  terrain[3] = -9999
  const north = 2000 + side
  const xy = nazko
    ? [0.625, 99.875, 0.875, 99.875, 0.1, 99.875]
    : [0.1, 79.8, 1.5, 79.5, 2.25, 79.7, 3.25, 79.7, 0.99999999999, 79.8, 0.4, 79.8, 0.1, 0.25, 0.5, 78]
  const z = nazko ? [-0.125, 0.75, 0] : [-0.125, 0.875, 0.75, 0.1, -0.125, -0.5, 0.125, 0.5]
  const rgb = Uint8Array.from({ length: z.length * 3 }, (_, i) => i + 20)
  const ids = nazko ? [width, plane + width + 1] : [0, 1, 4, 6, plane + width + 3]
  const crs = nazko ? 3005 : 26911
  return {
    id: nazko ? 'nazko' : '3793',
    crs,
    origin: nazko ? [1000.25, 2000.25] : [1000, 2000],
    size: nazko ? 100 : 80,
    xy: new Float64Array(xy),
    rgb,
    positions: Float32Array.from(z.flatMap((v, i) => [xy[2 * i], xy[2 * i + 1], v])),
    rasters: {
      dtm: {
        schema: nazko ? 'nazko-raster-v1' : 'revelstoke-raster-v1',
        dataset: nazko ? 3794 : 3793,
        crs: 'EPSG:' + crs,
        width: side,
        height: side,
        west: 1000,
        north,
        resolution: 1,
        noData: -9999,
        values: terrain,
      },
    },
    voxels: {
      ids: Uint32Array.from(ids),
      counts: new Uint32Array(ids.length).fill(2),
      summary: {
        height_reference: 'metres above DTM',
        band_count: 3,
        grid: { width, height: width, transform: [nazko ? 1000.5 : 1000, 0.5, 0, north, 0, -0.5] },
      },
    },
  } as Cloud
}

describe('source voxel sample registration', () => {
  it('keeps signed Z until terrain subtraction, clips gaps, below-ground and NoData, and preserves original colours', () => {
    const cloud = survey()
    const original = cloud.positions.slice()
    const frame = overlayFrame(cloud)!
    const overlay = sampleOverlay(frame, new Uint32Array([0, 1, 2, 3, 4]), 'rgb')!
    expect(overlay.count).toBe(3)
    expect(overlay.geometry.positions).toEqual(new Float32Array([0.1, 79.3, 0.125, 1.5, 79, 0.625, 1, 79.3, 0.125]))
    expect(overlay.geometry.colors).toEqual(new Uint8Array([20, 21, 22, 23, 24, 25, 32, 33, 34]))
    // The last point has rounded display X=1 but belongs west of the terrain and voxel edges.
    expect(overlay.geometry.pickIndices).toEqual(new Int32Array([0, 4, 1]))
    expect(cloud.positions).toEqual(original)
  })
  it('uses the Nazko fractional origin and separate DTM and half-metre grid edges', () => {
    const frame = overlayFrame(survey(true))!
    const overlay = sampleOverlay(frame, new Uint32Array([0, 1]), 'white')!
    expect(overlay.count).toBe(2)
    expect(overlay.geometry.positions).toEqual(new Float32Array([0.375, 99.625, 0.125, 0.625, 99.625, 0.5]))
    expect(overlay.geometry.colors).toEqual(new Uint8Array(6).fill(255))
  })
  it('follows the visible count and band filters and maps picks to the filtered cube index', () => {
    const frame = overlayFrame(survey())!
    const indices = new Uint32Array([4])
    const result = sampleOverlay(frame, indices, 'rgb')!
    expect(result.count).toBe(1)
    expect(result.geometry.pickIndices).toEqual(new Int32Array([0]))
    expect(result.geometry.colors).toEqual(new Uint8Array([23, 24, 25]))
    expect(sampleOverlay(frame, new Uint32Array([2, 3]), 'white')).toBeNull()
    expect(sampleOverlay(frame, indices, 'off')).toBeNull()
    const plain = overlayFrame({ ...survey(), rgb: undefined })!
    expect(sampleOverlay(plain, indices, 'rgb')).toBeNull()
    expect(sampleOverlay(plain, indices, 'white')?.count).toBe(1)
  })
  it('disables overlays when XY, terrain, registration, or survey identity is unavailable', () => {
    const cloud = survey()
    expect(overlayFrame({ ...cloud, rasters: undefined })).toBeNull()
    expect(overlayFrame({ ...cloud, xy: undefined })).toBeNull()
    expect(overlayFrame({ ...cloud, id: '3792' })).toBeNull()
    expect(overlayFrame({ ...cloud, crs: 3005 })).toBeNull()
    const dtm = cloud.rasters!.dtm!
    expect(overlayFrame({ ...cloud, rasters: { dtm: { ...dtm, west: dtm.west + 0.5 } } })).toBeNull()
    expect(overlayFrame({ ...cloud, rasters: { dtm: { ...dtm, values: dtm.values.map(() => null) } } })).toBeNull()
    cloud.voxels!.summary.grid.transform[0] += 0.5
    expect(overlayFrame(cloud)).toBeNull()
  })
})
