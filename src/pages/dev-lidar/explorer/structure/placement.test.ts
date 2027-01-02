import { describe, expect, it } from 'vitest'
import type { Cloud } from '../cloud'
import type { Bounds } from '../sceneData'
import { lookAt, moved, outside, placeFile } from './placement'

/** A 50 m plot with heights above ground. The ground is at 700 m in the west and 710 m in the east. */
const plot: Cloud = {
  id: 'p',
  label: 'Plot',
  origin: [500000, 5970000],
  crs: 32610,
  size: 50,
  sourceCount: 3,
  source: 'test',
  ids: Uint32Array.of(0, 1, 2),
  positions: Float32Array.of(5, 25, 0, 45, 25, 2, 25, 25, 30),
  elevation: Float64Array.of(700, 712, 735),
  heightRange: [0, 30],
  models: [],
}
const box = (x: number, y: number, z: number, size = 4): Bounds => [x, y, z, x + size, y + size, z + 10]

describe('placing a local file on the plot', () => {
  it('uses map coordinates that fall on the plot and lowers elevations to the ground there', () => {
    const file = box(500043, 5970023, 710)
    const placed = placeFile(plot, file, false)
    expect(placed).toMatchObject({ spot: 'map', datum: 'elevation', matched: true, away: 0, lowered: 710 })
    expect(moved(file, placed.shift)).toEqual([43, 23, 0, 47, 27, 10])
    expect(placeFile(plot, box(500043, 5970023, 0), false)).toMatchObject({
      datum: 'height',
      shift: [-500000, -5970000, 0],
    })
  })
  it('never ties small local coordinates to the plot by itself', () => {
    const placed = placeFile(plot, box(-2, -2, 1), false)
    expect(placed).toMatchObject({ spot: 'centre', matched: false, shift: [25, 25, 0] })
    expect(placed.spots).toEqual(['plot', 'centre'])
    expect(placeFile(plot, box(-2, -2, 1), false, { spot: 'plot' })).toMatchObject({ spot: 'plot', shift: [0, 0, 0] })
    // A choice that would put the file out of sight is not taken.
    expect(placeFile(plot, box(-2, -2, 1), false, { spot: 'map' }).spot).toBe('centre')
  })
  it('stands the synthetic example on the ground in the middle, even when its numbers would match', () => {
    const placed = placeFile({ ...plot, crs: 0, origin: [0, 0] }, box(10, 10, 3), true)
    expect(placed).toMatchObject({ spot: 'centre', datum: 'ground', matched: false, shift: [13, 13, -3] })
  })
  it('reads a local file with elevations in the frame of its points', () => {
    const local: Cloud = {
      ...plot,
      crs: 0,
      origin: [100, 200],
      elevation: undefined,
      local: { normalized: false, originZ: 300, segments: false, withheld: 0, format: 6 },
    }
    expect(placeFile(local, box(110, 210, 301), false)).toMatchObject({ spot: 'map', shift: [-100, -200, -300] })
    // Without a coordinate system only an overlap ties two files together.
    expect(placeFile(local, box(400, 210, 301), false)).toMatchObject({ spot: 'centre', matched: false })
  })
  it('uses the detail tile as the plot, and reports bounds only for what reaches outside', () => {
    const tile = { ...plot, detailTile: 7 }
    expect(placeFile(tile, box(0, 0, 0), true).shift).toEqual([28, 28, 0])
    expect(outside(plot, [1, 1, 0, 49, 49, 30])).toBeNull()
    expect(outside(plot, [1, 1, -3, 49, 49, 30])).not.toBeNull()
  })
})

it('centres the camera on part of the scene', () => {
  const scene: Bounds = [0, 0, 0, 50, 50, 30]
  const top = { elevation: 90, azimuth: 0, zoom: 1, panX: 0, panY: 0 }
  const same = lookAt(top, scene, scene, 800, 600)
  expect([same.panX, same.panY]).toEqual([-0, 0])
  const near = lookAt(top, scene, [40, 20, 0, 50, 30, 30], 800, 600)
  expect(near.zoom).toBeGreaterThan(3)
  expect(near.panX).toBeLessThan(0)
  expect(Math.abs(near.panY)).toBeLessThan(1e-9)
})
