import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import raw from './campus-curbs.json'
import {
  BLOCK_WIDTH,
  CURB_STEP,
  CURB_WIDTH,
  curbKinds,
  curbPaints,
  curbHeight,
  curbPoints,
  curbThings,
  type CampusCurbs,
  type Curb,
} from './curbPieces'
import { GUTTER, curbGround } from './curbGround'
import type { Piece, Vector, XY } from './solids'

const { curbs } = raw as unknown as CampusCurbs
const roads = JSON.parse(
  readFileSync(new URL('./campus-roads.json', import.meta.url), 'utf8'),
) as GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { kind: string }>
const LAT = 111_300
const LNG = LAT * Math.cos((53.8925 * Math.PI) / 180)
const HERE: XY = [-122.8138, 53.8925]
const at = (east: number, north: number): XY => [HERE[0] + east / LNG, HERE[1] + north / LAT]
const metres = ([x, y]: XY, from = HERE): XY => [(x - from[0]) * LNG, (y - from[1]) * LAT]
const made = (line: XY[], more?: Partial<Curb>): Curb => ({
  id: 'made-up',
  kind: 'raised',
  height: 0.15,
  high: 'left',
  line,
  ...more,
})
/** Every corner of a curb in metres from `HERE`, on ground whose height `ground` says. */
function drawn(curb: Curb, buried = 0.6, ground: (at: XY) => number = () => 0) {
  const corners: Vector[] = []
  for (const { places, draw } of curbThings(curb, 'real', false))
    draw(
      (place, height): Piece => {
        const [east, north] = metres(place)
        return (x, y, up) => corners.push([east + x, north + y, height + up])
      },
      places.map(ground),
      buried,
    )
  return corners
}
const span = (all: Vector[], axis: number) => {
  const own = all.map((p) => p[axis])
  return [Math.min(...own), Math.max(...own)]
}
const lengthOf = ({ line }: Curb) => line.slice(1).reduce((sum, p, i) => sum + Math.hypot(...metres(p, line[i])), 0)

describe('a curb', () => {
  it('is 15 cm wide on its high side, as high as measured, with its foot in the ground', () => {
    const line = [at(0, 0), at(10, 0)]
    const left = drawn(made(line, { height: 0.13 }))
    expect(left.length % 3).toBe(0)
    expect(left.flat().every(Number.isFinite)).toBe(true)
    for (const [axis, low, high] of [
      [0, 0, 10],
      [1, 0, CURB_WIDTH],
      [2, -0.3, 0.13],
    ]) {
      expect(span(left, axis)[0]).toBeCloseTo(low, 3)
      expect(span(left, axis)[1]).toBeCloseTo(high, 3)
    }
    expect(span(drawn(made(line, { high: 'right' })), 1)[0]).toBeCloseTo(-CURB_WIDTH, 3)
    // A floor's drawing has no ground to hide the foot.
    expect(span(drawn(made(line), 0), 2)[0]).toBe(0)
  })

  it('is 60 cm wide round its line for a barrier block', () => {
    const block = drawn(made([at(0, 0), at(2.4, 0)], { kind: 'block', height: 0.7 }))
    expect(span(block, 1)[0]).toBeCloseTo(-BLOCK_WIDTH / 2, 3)
    expect(span(block, 1)[1]).toBeCloseTo(BLOCK_WIDTH / 2, 3)
    expect(span(block, 2)[1]).toBeCloseTo(0.7)
    const box = drawn(made([at(0, 0), at(1.5, 0)], { kind: 'block', height: 0.7, width: 0.75 }))
    expect(span(box, 1)[1]).toBeCloseTo(0.375, 3)
  })

  it('follows ground that rises and falls, with a point every few metres', () => {
    const points = curbPoints(made([at(0, 0), at(40, 0)]))
    for (const [i, { at: to }] of points.slice(1).entries())
      expect(Math.hypot(...metres(to, points[i].at))).toBeLessThanOrEqual(CURB_STEP + 0.001)
    const hump = (place: XY) => 0.8 * Math.sin(metres(place)[0] / 8)
    const tops = drawn(made([at(0, 0), at(40, 0)]), 0.6, hump).filter(([x, , up]) => up > hump(at(x, 0)))
    expect(tops.length).toBeGreaterThan(20)
    for (const [x, , up] of tops) expect([0.125, 0.15]).toContain(Math.round((up - hump(at(x, 0))) * 1000) / 1000)
  })

  it('keeps its width round a corner and closes a ring', () => {
    const ring = [at(0, 0), at(6, 0), at(6, 6), at(0, 6), at(0, 0)]
    const all = drawn(made(ring))
    // Drawn anticlockwise, so its left is inside.
    expect(span(all, 0).map((n) => Math.round(n * 1000) / 1000)).toEqual([0, 6])
    expect(all.some(([x, y]) => Math.hypot(x - CURB_WIDTH, y - CURB_WIDTH) < 0.002)).toBe(true)
  })

  it('comes down to a lip and goes up again, softly', () => {
    const dip = made([at(0, 0), at(9, 0)], { dips: [[2, 3, 5, 6.5, 0.02]] })
    const high = (along: number) => curbHeight(dip, along, 9)
    expect([0, 1.9, 3, 4, 5, 6.5, 9].map(high)).toEqual([0.15, 0.15, 0.02, 0.02, 0.02, 0.15, 0.15])
    expect(high(2.5)).toBeCloseTo(0.085, 3)
    // Less steep where it begins than in its middle.
    expect(high(2) - high(2.1)).toBeLessThan((high(2.4) - high(2.6)) / 4)
    const heights = curbPoints(dip).map(({ along, height }) => [Math.round(along * 100) / 100, height])
    for (const place of [2, 3, 5, 6.5]) expect(heights.map(([along]) => along)).toContain(place)
  })

  it('is one curb over a joint, also in a dip and beside one of another height', () => {
    const [a, b] = [
      made([at(-5, 0), at(0, 0)], { to: 0.12, dips: [[4, 4.8, 5.4, 6.4, 0.03]] }),
      made([at(0, 0), at(5, 0)], { height: 0.09, from: 0.12, dips: [[-1, -0.2, 0.4, 1.4, 0.03]] }),
    ]
    expect(curbHeight(a, 5, 5)).toBeCloseTo(curbHeight(b, 0, 5), 6)
    expect(curbHeight({ ...a, dips: [] }, 5, 5)).toBeCloseTo(0.12, 6)
    expect(curbHeight({ ...b, dips: [] }, 2, 5)).toBeCloseTo(0.09, 6)
  })

  it('ends in the ground where nothing goes on', () => {
    const end = made([at(0, 0), at(6, 0)], { dips: [[0, 0, 0, 0.45, 0]] })
    const tops = drawn(end).filter(([x]) => x < 0.001)
    expect(Math.max(...tops.map(([, , up]) => up))).toBeCloseTo(0, 6)
  })

  it('has paint on its slopes and not on the lip', () => {
    const colours = (more?: Partial<Curb>) => {
      const seen = new Map<string, number[]>()
      for (const { places, draw } of curbThings(made([at(0, 0), at(9, 0)], { paint: 'red', ...more }), 'real', false))
        draw(
          (place): Piece =>
            (...[, , , colour]) =>
              void seen.set(colour.join(), [...(seen.get(colour.join()) ?? []), metres(place)[0]]),
          places.map(() => 0),
          0.6,
        )
      return [...seen.values()].filter((all) => all.every((x) => x > 2.9 && x < 5.1))
    }
    expect(colours({ dips: [[2, 3, 5, 6, 0.02]] }).length).toBeGreaterThan(0)
    expect(colours({ dips: [[2, 3, 5, 6, 0.02, 0, 1]] })).toEqual([])
  })
})

describe('the ground at a curb', () => {
  it('is a sloped piece behind each dip, on the high side, with joints that fan out', () => {
    const { features } = curbGround([made([at(0, 0), at(9, 0)], { dips: [[2, 3, 5, 6, 0.02, 1.5]], gutter: 0.3 })])
    const [, , ramp, joint] = features.map(({ geometry }) => geometry.coordinates as unknown as XY[][])
    const round = (ring: XY[]) => ring.map((p) => metres(p).map((n) => Math.round(n * 10) / 10 + 0))
    expect(round((ramp as unknown as XY[][][])[0][0])).toEqual([[2, 0], [3, 0], [5, 0], [6, 0], [5, 1.5], [3, 1.5], [2, 0]]) // prettier-ignore
    expect(joint.map(round)).toEqual([[[2, 0], [3, 1.5], [5, 1.5], [6, 0]], [[3, 0], [3, 1.5]], [[5, 0], [5, 1.5]]]) // prettier-ignore
  })

  it('has a gutter that goes on from curb to curb and narrows to nothing at its ends', () => {
    const [a, b] = [made([at(0, 0), at(5, 0)], { gutter: 0.3 }), made([at(5, 0), at(9, 0)], { gutter: 0.3 })]
    const [gutter, seam] = curbGround([b, a, made([at(20, 0), at(29, 0)])]).features
    const strips = (gutter.geometry.coordinates as unknown as XY[][][]).map(([ring]) => ring.map((p) => metres(p)))
    expect(strips).toHaveLength(1)
    // How wide it is, at its ends and in the middle, also over the joint.
    const [line] = (seam.geometry.coordinates as unknown as XY[][]).map((all) => all.map((p) => metres(p)))
    const wide = (x: number) => Math.min(...line.filter((p) => Math.abs(p[0] - x) < 0.01).map((p) => p[1]))
    expect([0, 1.2, 5, 9].map(wide).map((y) => Math.abs(Math.round(y * 100) / 100))).toEqual([0, GUTTER, GUTTER, 0])
    // On the road, which is on the other side than the curb's top.
    for (const [, y] of strips[0]) expect(y).toBeLessThan(0.001)
  })

  it('has a gutter all the way round an island', () => {
    const ring = [at(0, 0), at(6, 0), at(6, 6), at(0, 6), at(0, 0)]
    const [gutter] = curbGround([made(ring, { gutter: 0.3 })]).features
    expect((gutter.geometry.coordinates as unknown as XY[][][])[0]).toHaveLength(2)
  })
})

describe('campus-curbs.json', () => {
  it('has curbs of kinds that can be drawn, each once', () => {
    expect(raw.format).toBe('campus-curbs')
    expect(new Set(curbs.map(({ id }) => id)).size).toBe(curbs.length)
    for (const curb of curbs) {
      const { id, kind, paint, height, high, line, dips = [] } = curb
      expect(curbKinds, id).toContain(kind)
      if (paint) expect(curbPaints, id).toContain(paint)
      expect(['left', 'right'], id).toContain(high)
      expect(height, id).toBeGreaterThanOrEqual(0)
      expect(height, id).toBeLessThanOrEqual(kind === 'block' ? 0.9 : 0.6)
      expect(line.length, id).toBeGreaterThan(1)
      expect(lengthOf(curb), id).toBeGreaterThan(0.3)
      if (kind === 'block') expect(lengthOf(curb), id).toBeLessThan(3.2)
      // The strip at its foot is drawn to the left of the line.
      if (kind === 'raised') expect(high, id).toBe('right')
      for (const [start, lip, lipEnd, end, down] of dips) {
        expect([start, lip, lipEnd, end], id).toEqual([start, lip, lipEnd, end].sort((a, b) => a - b))
        expect(end, id).toBeGreaterThan(0)
        expect(start, id).toBeLessThan(lengthOf(curb))
        expect(down, id).toBeLessThan(height)
      }
      for (const [lng, lat] of line) {
        expect(Math.abs(lng + 122.8138), id).toBeLessThan(0.012)
        expect(Math.abs(lat - 53.8918), id).toBeLessThan(0.007)
      }
    }
  })

  it('lies on the edge of the asphalt that the ground draws, point for point', () => {
    const edge = new Set<string>()
    for (const { properties, geometry } of roads.features)
      if (['road', 'parking'].includes(properties.kind))
        for (const part of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
          for (const ring of part) for (const p of ring) edge.add(String(p))
    const all = curbs.filter(({ kind }) => kind === 'raised').flatMap(({ line }) => line.slice(1, -1))
    expect(all.filter((p) => edge.has(String(p))).length / all.length).toBeGreaterThan(0.97)
  })

  it('runs straight or in even curves, with nothing that wobbles', () => {
    const wobbles = curbs
      .filter(({ kind }) => kind === 'raised')
      .flatMap(({ id, line }) => {
        const all = line.map((p) => metres(p))
        const turns = all.slice(1, -1).map(([x, y], i) => {
          const [a, b] = [all[i], all[i + 2]]
          const turn = Math.atan2(b[1] - y, b[0] - x) - Math.atan2(y - a[1], x - a[0])
          return Math.atan2(Math.sin(turn), Math.cos(turn))
        })
        // There and back within two steps, by more than the measuring and the rounding make.
        return turns.slice(1).flatMap((turn, i) => {
          const step = Math.hypot(all[i + 2][0] - all[i + 1][0], all[i + 2][1] - all[i + 1][1])
          const [less, more] = [Math.abs(turns[i]), Math.abs(turn)].sort((a, b) => a - b)
          return turn * turns[i] < 0 && less > 0.12 && more < 0.6 && step < 2 ? [id] : []
        })
      })
    expect(wobbles).toEqual([])
  })

  it('stays small, as a file and as shapes', () => {
    expect(readFileSync(new URL('./campus-curbs.json', import.meta.url)).length).toBeLessThan(150_000)
    // Six numbers of four bytes for a corner.
    const bytes = curbs.reduce((sum, curb) => sum + drawn(curb).length * 24, 0)
    expect(bytes).toBeLessThan(3_000_000)
    expect(
      curbs
        .flatMap((curb) => drawn(curb))
        .flat()
        .every(Number.isFinite),
    ).toBe(true)
  })
})
