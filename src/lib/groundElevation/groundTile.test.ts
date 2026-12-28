import { describe, expect, it } from 'vitest'
import {
  besideOf,
  cellM,
  contourSteps,
  coverReaches,
  enlarge,
  FROM,
  lidarUrl,
  mix,
  only,
  slopePicture,
  spacingsFor,
  terrarium,
  TILE,
  tileAt,
  tileBox,
} from './groundTile'

const flat = (height: number) => new Float32Array(TILE * TILE).fill(height)
/** Heights on the left half of the tile only. */
const leftHalf = (height: number) => flat(height).map((h, i) => (i % TILE < TILE / 2 ? h : NaN))

describe('mixing sources', () => {
  it('takes the best source in each cell and remembers which', () => {
    const file = flat(NaN)
    file[0] = 7
    const { heights, from } = mix(flat(100), leftHalf(90), file, 5)
    expect([heights[0], from[0]]).toEqual([7, FROM.file])
    expect([heights[1], from[1]]).toEqual([90, FROM.lidar])
    expect([heights[TILE - 1], from[TILE - 1]]).toEqual([100, FROM.general])
  })

  it('eases only the general ground, further the more the two disagree', () => {
    const row = (lidar: number) => mix(flat(100), leftHalf(lidar), null, 5).heights.slice(0, TILE)
    const [near, far] = [row(98), row(90)]
    expect(near[TILE / 2 - 1]).toBe(98)
    expect(far[TILE / 2 - 1]).toBe(90)
    // No cliff at the seam: the first general cell is close to the LiDAR beside it.
    expect(far[TILE / 2]).toBeLessThan(90.5)
    const reach = (r: Float32Array) => r.findIndex((h, i) => i >= TILE / 2 && h > 99.99) - TILE / 2
    expect(reach(near)).toBeLessThanOrEqual(25 / 5)
    expect(reach(far)).toBeGreaterThan(reach(near) * 3)
    expect(reach(far)).toBeLessThanOrEqual(150 / 5)
  })

  it('eases across the edge of a tile the LiDAR stops at', () => {
    const beside = besideOf(5, (dx, dy) => (dx === -1 && dy === 0 ? flat(-10) : null))
    const { heights } = mix(flat(100), null, null, 5, beside)
    expect(heights[0]).toBeLessThan(90.5)
    expect(heights[40]).toBe(100)
  })

  it('leaves unknown ground unknown', () => {
    const { heights, from } = mix(null, leftHalf(90), null, 5)
    expect([heights[TILE - 1], from[TILE - 1]]).toEqual([NaN, FROM.nothing])
  })

  it('gives each source its own contours', () => {
    const ground = mix(flat(100), leftHalf(100), null, 5)
    expect([only(ground, true)[0], only(ground, true)[TILE - 1]]).toEqual([100, NaN])
    expect([only(ground, false)[0], only(ground, false)[TILE - 1]]).toEqual([NaN, 100])
  })
})

describe('tiles', () => {
  it('enlarges a slope without facets', () => {
    const out = enlarge((c) => c * 10, 2, 5, 9)
    const steps = new Set(Array.from({ length: 200 }, (_, i) => (out[i + 21] - out[i + 20]).toFixed(2)))
    expect([...steps]).toEqual(['2.50'])
    // Tile 5 of 4 across is the second quarter of its parent, from cell 64.
    expect(out[0]).toBeCloseTo((64 + 0.5 / 4 - 0.5) * 10, 3)
  })

  it('reads back as Terrarium', () => {
    const out = terrarium({ heights: Float32Array.of(612.5, NaN) })
    expect(out[0] * 256 + out[1] + out[2] / 256 - 32768).toBe(612.5)
    expect(out[4] * 256 + out[5]).toBe(32768)
  })

  it('asks NRCan for the tile’s own cells and nothing else', () => {
    const url = new URL(lidarUrl(14, 2605, 5266))
    const box = url.searchParams.get('BoundingBox')!.split(',').slice(0, 4).map(Number)
    const [west, south, east, north] = tileBox(14, 2605, 5266)
    const cell = (east - west) / TILE
    expect(Math.floor((box[2] - box[0]) / cell) + 1).toBe(TILE)
    expect(Math.floor((box[3] - box[1]) / cell) + 1).toBe(TILE)
    expect(box[0] - west).toBeCloseTo(cell / 2, 2)
    expect(north - box[3]).toBeCloseTo(cell / 2, 2)
    expect(box[1]).toBeGreaterThan(south)
  })

  it('knows a tile the LiDAR misses', () => {
    const cover = new Uint8Array(TILE * TILE)
    cover[100 * TILE + 40] = 1
    // At zoom 13 a tile is 16 cells of the cover: columns 32 to 48, rows 96 to 112.
    expect(coverReaches(cover, 13, 2, 6)).toBe(true)
    expect(coverReaches(cover, 13, 5, 6)).toBe(false)
  })

  it('measures its cells', () => {
    const [, y] = tileAt(-122.75, 53.92, 12)
    expect(cellM(12, Math.floor(y))).toBeCloseTo(22.5, 0)
  })
})

describe('slope', () => {
  const ramp = (percent: number, cell: number) => {
    const heights = Float32Array.from({ length: TILE * TILE }, (_, i) => ((i % TILE) * cell * percent) / 100)
    return { heights, from: new Uint8Array(TILE * TILE).fill(FROM.lidar) }
  }
  const middle = (128 * TILE + 128) * 4
  it('colours the steep classes and leaves the rest clear', () => {
    expect(slopePicture(ramp(20, 5.6), 5.6)[middle + 3]).toBe(0)
    expect([...slopePicture(ramp(40, 5.6), 5.6).slice(middle, middle + 4)]).toEqual([240, 180, 92, 255])
    expect([...slopePicture(ramp(60, 5.6), 5.6).slice(middle, middle + 4)]).toEqual([200, 69, 47, 255])
  })
})

describe('contour spacing', () => {
  it('follows the source, not only the zoom', () => {
    expect(contourSteps(15, true, 0)).toEqual([2, 10])
    expect(contourSteps(15, false, 0)).toEqual([20, 100])
  })
  it('never draws the general ground closer than it can hold', () => {
    expect(contourSteps(16, false, 1)).toEqual([10, 50])
    expect(contourSteps(16, true, 1)).toEqual([1, 5])
    expect(spacingsFor(false)).toEqual([0, 10, 20])
  })
  it('ignores a close spacing zoomed out', () => {
    expect(contourSteps(11, true, 1)).toEqual([50, 250])
    expect(contourSteps(13, true, 1)[0]).toBe(5)
  })
})
