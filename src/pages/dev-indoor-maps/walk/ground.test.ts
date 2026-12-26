import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Paving } from '../groundLines'
import paving from '../campus-paving.json'
import roads from '../campus-roads.json'
import site from '../campus-site.json'
import { cutGround, groundOrder, type GroundInput } from './cutGround'
import { groundPaint } from './groundPaint'
import { walls } from '../outdoorPieces'
import { groundColour, metres, walkGround, type Shapes } from './outdoors'

type Triangle = { kind: string; corners: [number, number, number][] }
const flat = { height: () => 5, shaped: () => false, box: [0, 32, 0, 32] } satisfies Partial<GroundInput>
const square = (x: number, z: number, size: number): [number, number][] =>
  [[x, z], [x + size, z], [x + size, z + size], [x, z + size], [x, z]] // prettier-ignore
function cut(input: GroundInput): Triangle[] {
  const { positions: p, kinds } = cutGround(input)
  return kinds.map((kind, i) => ({
    kind,
    corners: [0, 3, 6].map((k) => [p[9 * i + k], p[9 * i + k + 1], p[9 * i + k + 2]] as [number, number, number]),
  }))
}
const area = ({ corners: [a, b, c] }: Triangle) => ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])) / 2
const areaOf = (list: Triangle[], kind: string) =>
  list.filter((one) => one.kind === kind).reduce((sum, one) => sum + area(one), 0)

describe('the ground at eye level', () => {
  it('has one kind at each place, the one that lies on top', () => {
    const list = cut({
      ...flat,
      shapes: [
        { kind: 'road', rings: [square(3, 3, 10)] },
        { kind: 'white', rings: [square(4, 4, 2)] },
      ],
    })
    expect(areaOf(list, 'white')).toBeCloseTo(4, 2)
    expect(areaOf(list, 'road')).toBeCloseTo(96, 2)
    expect(areaOf(list, 'grass')).toBeCloseTo(32 * 32 - 100, 1)
    // Seen from above.
    expect(list.every((one) => area(one) > 0)).toBe(true)
  })
  it('leaves a hole in a shape to what is under it', () => {
    const list = cut({ ...flat, shapes: [{ kind: 'walk', rings: [square(2, 2, 12), square(6, 6, 4)] }] })
    expect(areaOf(list, 'walk')).toBeCloseTo(128, 2)
  })
  it('follows the height, and has no gap between a large square and a small one', () => {
    const height = (x: number, z: number) => (x > 20 ? Math.sin(x) * Math.cos(z) : 0)
    const list = cut({ ...flat, height, shapes: [] })
    expect(areaOf(list, 'grass')).toBeCloseTo(32 * 32, 1)
    // An edge inside the square belongs to two triangles.
    const edges = new Map<string, number>()
    for (const { corners } of list)
      corners.forEach((a, k) => {
        const ends = [a, corners[(k + 1) % 3]].map((p) => p.map((v) => v.toFixed(3)).join())
        const key = ends.sort().join('|')
        edges.set(key, (edges.get(key) ?? 0) + 1)
      })
    const rim = [...edges].filter(([, count]) => count === 1).map(([key]) => key.split('|').map((p) => p.split(',')))
    expect(rim.every(([a, b]) => [0, 2].some((k) => a[k] === b[k] && (+a[k] === 0 || +a[k] === 32)))).toBe(true)
  })
  it('stops where nothing was surveyed', () => {
    const list = cut({ ...flat, height: (x) => (x > 16 ? NaN : 5), shapes: [] })
    expect(areaOf(list, 'grass')).toBeCloseTo(16 * 32, 1)
  })
})

describe('what is laid and painted on the ground', () => {
  const paint = groundPaint(roads as unknown as Shapes, paving as unknown as Paving, site, metres.at)
  const kinds = new Set(paint.map(({ kind }) => kind))
  it('has the lots’ lines, the pavers and the joints of the walks', () => {
    for (const kind of ['white', 'yellow', 'joint', 'band', 'pavers16', 'old', 'brick', 'asphalt'])
      expect(kinds).toContain(kind)
  })
  it('has a place in the order and a colour for each', () => {
    for (const kind of [...kinds, ...(roads as unknown as Shapes).features.map(({ properties }) => properties.kind)]) {
      expect(groundOrder).toContain(kind)
      for (const dark of [false, true]) expect(groundColour(kind, 'real', dark)).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
})

it('steps at the wall that holds up the hill, not in front of it', () => {
  const read = (name: string) => new Uint8Array(readFileSync(new URL('../' + name, import.meta.url)))
  const ground = walkGround({ survey: read('campus-ground.bin'), grade: read('campus-grade.bin') })
  const { at, toward, back, tops } = walls.find(({ id }) => id === 'dining-hill-wall')!
  const turn = (toward * Math.PI) / 180
  /** Metres along the wall, and out from its middle on the low side. */
  const beside = (along: number, out: number) => {
    const right = out - back
    const east = along * Math.sin(turn) + right * Math.cos(turn)
    const north = along * Math.cos(turn) - right * Math.sin(turn)
    return ground.at([at[0] + east / 65_600.33, at[1] + north / 111_250])
  }
  const foot = ground.at(at)
  for (const along of [1, 3, 5, 7]) {
    expect(Math.abs(beside(along, 0.4) - foot)).toBeLessThan(0.3)
    // The hill comes up to the wall's top, which its railing stands on.
    const top = tops.filter(([far]) => far <= along + 1).pop()![1]
    expect(Math.abs(beside(along, -0.8) - foot - top)).toBeLessThan(1.3)
    expect(beside(along, -0.8) - beside(along, 0.4)).toBeGreaterThan(1)
  }
})
