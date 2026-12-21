import { describe, expect, it } from 'vitest'
import {
  NA,
  burnLine,
  burnLineBuffer,
  burnPolygon,
  costDistance,
  distanceToMarked,
  focal3,
  inverseDistance,
  labelPatches,
  slopePercent,
} from './grid'
import { bankfullDepth, valleyConfine } from './vca'

const shape = (width: number, height: number, cell = 10) => ({ width, height, cell })
const burnt = (fn: (burn: (i: number) => void) => void) => {
  const cells: number[] = []
  fn((i) => cells.push(i))
  return [...new Set(cells)].sort((a, b) => a - b)
}

describe('grid operations', () => {
  it("gives a plane's slope in percent and none at the edge", () => {
    // Rises 1 m per 10 m cell to the east: 10 %.
    const dem = Array.from({ length: 25 }, (_, i) => i % 5)
    const slope = slopePercent(dem, shape(5, 5))
    expect(slope[12]).toBeCloseTo(10)
    expect(slope[0]).toBeNaN()
  })

  it('measures exact distance to the nearest marked cell', () => {
    const marked = new Uint8Array(25)
    marked[0] = 1
    const d = distanceToMarked(marked, shape(5, 5))
    expect(d[0]).toBe(0)
    expect(d[24]).toBeCloseTo(Math.hypot(40, 40))
    expect(d[4]).toBeCloseTo(40)
  })

  it('accumulates the mean friction of each step times its length', () => {
    const friction = new Float64Array(9).fill(2)
    friction[4] = NaN
    const sources = new Uint8Array(9)
    sources[0] = 1
    const cost = costDistance(friction, sources, shape(3, 3))
    expect(cost[0]).toBe(0)
    expect(cost[1]).toBeCloseTo(10) // (0 + 2) / 2 × 10
    expect(cost[2]).toBeCloseTo(30) // + (2 + 2) / 2 × 10
    expect(cost[4]).toBeNaN() // impassable
    expect(cost[8]).toBeCloseTo(cost[5] + 20)
  })

  it('weights points by inverse distance and keeps a point on the centre', () => {
    const targets = new Uint8Array(5).fill(1)
    const points = [
      { col: 0, row: 0, value: 10 },
      { col: 4, row: 0, value: 20 },
    ]
    const v = inverseDistance(points, targets, shape(5, 1), 1000)
    expect(v[0]).toBe(10)
    expect(v[2]).toBeCloseTo(15)
    expect(v[1]).toBeCloseTo((10 / 100 + 20 / 900) / (1 / 100 + 1 / 900))
    expect(inverseDistance(points, targets, shape(5, 1), 15)[2]).toBeNaN()
  })

  it('closes, opens and takes the majority over 3 × 3 with missing cells ignored', () => {
    const mask = Uint8Array.from([1, 0, 1, 0, NA, 0, 1, 0, 1])
    expect(focal3(mask, shape(3, 3), 'max')[4]).toBe(1)
    expect(focal3(mask, shape(3, 3), 'min')[4]).toBe(0)
    expect(focal3(mask, shape(3, 3), 'modal')[4]).toBe(0) // 4 and 4: a tie goes to 0
    expect(focal3(Uint8Array.from([NA]), shape(1, 1), 'max')[0]).toBe(NA)
  })

  it('labels 8- and 4-connected patches', () => {
    const on = [1, 0, 0, 0, 1, 0, 0, 0, 1]
    expect(labelPatches((i) => on[i] === 1, shape(3, 3), 8).sizes).toEqual([0, 3])
    expect(labelPatches((i) => on[i] === 1, shape(3, 3), 4).sizes).toEqual([0, 1, 1, 1])
  })

  it('burns a line cell by cell, end to end', () => {
    expect(
      burnt((b) =>
        burnLine(
          [
            [0.5, 0.5],
            [4.5, 0.5],
          ],
          shape(5, 2),
          b,
        ),
      ),
    ).toEqual([0, 1, 2, 3, 4])
    expect(
      burnt((b) =>
        burnLine(
          [
            [0.5, 0.5],
            [2.5, 2.5],
          ],
          shape(3, 3),
          b,
        ),
      ),
    ).toEqual([0, 4, 8])
  })

  it('burns polygon cells by their centres and a line buffer by distance', () => {
    const square: [number, number][] = [
      [1, 1],
      [3, 1],
      [3, 3],
      [1, 3],
    ]
    expect(burnt((b) => burnPolygon([square], shape(4, 4), b))).toEqual([5, 6, 9, 10])
    expect(
      burnt((b) =>
        burnLineBuffer(
          [
            [0, 1.5],
            [4, 1.5],
          ],
          0.6,
          shape(4, 3),
          b,
        ),
      ),
    ).toEqual([4, 5, 6, 7])
  })
})

describe('valley confinement', () => {
  it("follows the VCA's bankfull regression", () => {
    // 1,000 km² and 600 mm: width = 1000^0.28 × 0.196 × 60^0.355.
    const width = 1000 ** 0.28 * 0.196 * 60 ** 0.355
    expect(bankfullDepth(100_000, 600)).toBeCloseTo(width ** 0.607 * 0.145)
    expect(bankfullDepth(100_000, null)).toBeLessThan(bankfullDepth(100_000, 600))
  })

  it('keeps a flat valley floor and leaves the steep walls out', () => {
    // A 60 × 41 valley at 10 m: flat 200 m wide floor, walls rising 50 % on each side.
    const width = 60,
      height = 41
    const dem = new Float64Array(width * height)
    for (let r = 0; r < height; r++)
      for (let c = 0; c < width; c++) dem[r * width + c] = 100 + Math.max(0, Math.abs(r - 20) - 10) * 5
    const result = valleyConfine({
      dem,
      width,
      height,
      cell: 10,
      streams: [
        {
          line: [
            [0, 20.5],
            [60, 20.5],
          ],
          upstreamAreaHa: 50_000,
          precipMm: 600,
        },
      ],
    })
    const at = (r: number, c: number) => result.valley[r * width + c]
    expect(at(20, 30)).toBe(1)
    expect(at(14, 30)).toBe(1)
    expect(at(3, 30)).toBe(0)
    expect(result.areaHa).toBeGreaterThan(0)
  })
})
