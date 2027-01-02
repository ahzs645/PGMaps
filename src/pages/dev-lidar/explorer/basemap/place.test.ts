import { expect, it, describe } from 'vitest'
import { lngLatToMercator, type GroundWindow } from '@pgmaps/geo-toolkit/terrain'
import { NAZKO, type Cloud } from '../cloud'
import { PLOTS } from '../usePlot'
import {
  fromPicture,
  groundMesh,
  meshLines,
  piecesOf,
  placeOf,
  relativeGround,
  rimAlpha,
  sampleGround,
  tilesOver,
  toPicture,
} from './place'

const core: Cloud = {
  id: PLOTS[0],
  label: 'Core',
  size: 50,
  crs: 3157,
  sourceCount: 1,
  origin: [516400, 5975500],
  positions: new Float32Array(3),
  ids: new Uint32Array(1),
  source: 'fixture',
  heightRange: [0, 20],
  models: [],
}
const nazko: Cloud = { ...core, id: NAZKO, size: 100, crs: 3005, origin: [1200000, 900000] }
const place = placeOf(core)!

it('has no place for a local file or a plot outside the published ones', () => {
  const local = { normalized: true, format: 3, originZ: 0, segments: false, withheld: 0 }
  expect(placeOf({ ...core, local })).toBeNull()
  expect(placeOf({ ...core, id: 'somewhere' })).toBeNull()
  expect(placeOf({ ...core, crs: 32610 })).toBeNull()
})

describe('reprojection', () => {
  it('puts the middle of the footprint at the centre and returns every local position', () => {
    const [x, y] = place.toLocal(place.centre)
    expect(x).toBeCloseTo(25, 3)
    expect(y).toBeCloseTo(25, 3)
    const back = place.toLocal(lngLatToMercator(...place.toLngLat([-190, 240])))
    expect(back[0]).toBeCloseTo(-190, 3)
    expect(back[1]).toBeCloseTo(240, 3)
  })

  it('keeps true ground distances, where Web Mercator stretches them', () => {
    const [west] = place.toLocal([place.centre[0] - place.half, place.centre[1]])
    const [, north] = place.toLocal([place.centre[0], place.centre[1] - place.half])
    // The sphere behind Web Mercator and the survey's ellipsoid differ by a few parts in a thousand.
    expect(Math.abs((25 - west) / place.metres - 1)).toBeLessThan(0.006)
    expect(Math.abs((north - 25) / place.metres - 1)).toBeLessThan(0.006)
  })

  it('turns the imagery from true north to grid north on BC Albers', () => {
    const albers = placeOf(nazko)!
    const [x0, y0] = albers.toLocal(albers.centre)
    const [x1, y1] = albers.toLocal([albers.centre[0], albers.centre[1] - albers.half])
    // The meridians of this conic lean by 0.8093 degrees for each degree from 126° W.
    const lean = ((albers.lngLat[0] + 126) * (Math.sin((50 * Math.PI) / 180) + Math.sin((58.5 * Math.PI) / 180))) / 2
    expect(lean).toBeGreaterThan(2)
    expect((Math.atan2(x0 - x1, y1 - y0) * 180) / Math.PI).toBeCloseTo(lean, 2)
  })
})

describe('picture', () => {
  it('gives the middle more pixels and comes back to the same position', () => {
    for (const at of [-1, -0.6, -0.1, 0, 0.05, 0.3, 1])
      expect(fromPicture(toPicture(at, place), place)).toBeCloseTo(at, 10)
    expect([toPicture(-1, place), toPicture(0, place), toPicture(1, place)]).toEqual([0, 0.5, 1])
    const edge = place.inner / place.half
    expect(toPicture(edge, place) - toPicture(-edge, place)).toBeCloseTo(0.5)
  })

  it('fades to nothing at the rim', () => {
    expect([rimAlpha(0, 0), rimAlpha(0.5, 0.5), rimAlpha(1, 0), rimAlpha(0.9, 0.9)]).toEqual([1, 1, 0, 0])
  })

  it('covers every pixel once with neighbouring tiles, cut where the scale changes', () => {
    const side = 128
    for (const [z, middle] of [
      [18, false],
      [20, true],
    ] as const) {
      const covered = new Uint8Array(side * side)
      const n = 2 ** z
      for (const { x, y } of tilesOver(place, z, middle))
        for (const { from, to } of piecesOf(
          [x / n, y / n, (x + 1) / n, (y + 1) / n],
          [256, 256],
          place,
          side,
          middle,
        )) {
          expect(from[0]).toBeGreaterThanOrEqual(0)
          expect(from[1] + from[3]).toBeLessThanOrEqual(256 + 1e-6)
          for (let r = to[1]; r < to[1] + to[3]; r++)
            for (let c = to[0]; c < to[0] + to[2]; c++) covered[r * side + c]++
        }
      // One check per level: an assertion for each pixel takes seconds on a busy machine.
      const quarter = side / 4
      const wrong: string[] = []
      for (let r = 0; r < side; r++)
        for (let c = 0; c < side; c++) {
          const inside = Math.min(r, c) >= quarter && Math.max(r, c) < side - quarter
          const shown = rimAlpha(fromPicture((c + 0.5) / side, place), fromPicture((r + 0.5) / side, place)) > 0
          const times = covered[r * side + c]
          if (middle ? times !== +inside : shown && times !== 1) wrong.push(`${c},${r}: ${times}`)
        }
      expect(wrong).toEqual([])
    }
  })

  it('asks for a modest number of tiles, nearest the plot first and none beyond the disc', () => {
    const wide = tilesOver(place, 18),
      middle = tilesOver(place, 20, true)
    expect(wide.length).toBeLessThan(70)
    expect(middle.length).toBeLessThan(70)
    const n = 2 ** 18
    expect([wide[0].x, wide[0].y]).toEqual(place.centre.map((at) => Math.floor(at * n)))
    expect(new Set(wide.map(({ x, y }) => x + '/' + y)).size).toBe(wide.length)
  })
})

describe('terrain relative to the plot', () => {
  const footprint: [number, number, number, number] = [0, 0, 50, 50]
  const hillside = (x: number, y: number) => 700 + 0.4 * (x - 25) + 0.1 * (y - 25)

  it('is level under the footprint and beside it, then follows the terrain', () => {
    const ground = relativeGround(hillside, footprint)!
    expect(ground.reference).toBeCloseTo(700)
    for (const [x, y] of [
      [0, 0],
      [25, 40],
      [50, 50],
      [52, 25],
    ])
      expect(ground.at(x, y)).toBe(0)
    // Far away the height is the real one above the plot's mean ground.
    expect(ground.at(325, 25)).toBeCloseTo(120, 5)
    expect(ground.at(-275, 25)).toBeCloseTo(-120, 5)
  })

  it('leaves the plot without a bank on a steep slope', () => {
    const ground = relativeGround(hillside, footprint)!
    let last = 0
    for (let x = 50; x < 330; x += 1) {
      const z = ground.at(x, 25)
      // The slope is 40%. Catching up from level ground takes up to twice that, never a wall.
      expect(Math.abs(z - last)).toBeLessThan(0.8)
      last = z
    }
    // Counted from the mean alone, the uphill edge would already stand 10 m above the returns' ground.
    expect(ground.at(54, 25)).toBeLessThan(0.1)
  })

  it('draws level ground where heights are missing and none at all without heights under the plot', () => {
    const ground = relativeGround((x, y) => (x > 200 ? NaN : hillside(x, y)), footprint)!
    expect(ground.at(250, 25)).toBe(0)
    expect(relativeGround(() => NaN, footprint)).toBeNull()
  })

  it('reads heights between cells and nothing outside the window', () => {
    const [west, north] = [-123, 54]
    const ground = {
      width: 3,
      height: 3,
      elevations: Float32Array.from([0, 1, 2, 0, 1, 2, 0, 1, 2]),
      bounds: [west, north - 0.003, west + 0.003, north],
    } as unknown as GroundWindow
    expect(sampleGround(ground, [west + 0.0015, north - 0.0015])).toBeCloseTo(1, 3)
    expect(sampleGround(ground, [west + 0.002, north - 0.0015])).toBeCloseTo(1.5, 3)
    expect(sampleGround(ground, [west - 0.001, north])).toBeNaN()
  })
})

it('builds triangles that face up, with picture positions inside the image', () => {
  const { positions, uvs } = groundMesh(place, (x) => x / 10)
  expect(positions.length / 3).toBe(uvs.length / 2)
  expect(positions.length / 9).toBeLessThan(2 * (meshLines(place).length - 1) ** 2)
  let down = 0
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, ay, , bx, by, , cx, cy] = positions.subarray(i, i + 9)
    if (!((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0)) down++
  }
  expect(down).toBe(0)
  expect(uvs.every((at) => at >= 0 && at <= 1)).toBe(true)
})
