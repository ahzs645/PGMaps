import { describe, expect, it } from 'vitest'

import type { XY } from '../solids'
import { creases, longCreases } from './creases'
import { groundEdges, indoorLines } from './lines'
import type { Shapes } from './outdoors'
import type { Part } from './part'

const flat = (place: readonly number[]): XY => [place[0], place[1]]
const box = (x0: number, z0: number, x1: number, z1: number) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]] // prettier-ignore
const shapes = (...drawn: [kind: string, ring: number[][]][]) =>
  ({
    type: 'FeatureCollection',
    features: drawn.map(([kind, ring]) => ({
      type: 'Feature',
      properties: { kind },
      geometry: { type: 'Polygon', coordinates: [ring] },
    })),
  }) as unknown as Shapes
const length = (lines: XY[][]) =>
  lines.reduce(
    (sum, line) => sum + line.slice(1).reduce((s, [x, z], i) => s + Math.hypot(x - line[i][0], z - line[i][1]), 0),
    0,
  )
/** Two triangles of a rectangle standing on `a` to `b`. */
const wall = ([ax, az]: XY, [bx, bz]: XY, low: number, high: number) => [
  ax, low, az, bx, low, bz, bx, high, bz,
  ax, low, az, bx, high, bz, ax, high, az,
] // prettier-ignore

describe('where a kind of ground ends', () => {
  it('goes round a road once, whatever number of drawings it is made of', () => {
    const { roads } = groundEdges(shapes(['road', box(0, 0, 20, 10)], ['road', box(20, 0, 40, 10)]), flat)
    expect(length(roads)).toBeCloseTo(100, 5)
    expect(roads.flat().some(([x, z]) => x === 20 && z > 0.5 && z < 9.5)).toBe(false)
  })

  it('has no edge between a road and the lot beside it', () => {
    const { roads } = groundEdges(shapes(['road', box(0, 0, 20, 10)], ['parking', box(20, 0, 40, 10)]), flat)
    expect(length(roads)).toBeCloseTo(100, 5)
  })

  it('has the edge of a road and of the walk along it', () => {
    const { roads, paths, crosswalks } = groundEdges(
      shapes(['road', box(0, 0, 20, 10)], ['walk', box(0, 10, 20, 12)], ['crossing', box(4, 2, 5, 8)]),
      flat,
    )
    expect(length(roads)).toBeCloseTo(60, 5)
    expect(length(paths)).toBeCloseTo(44, 5)
    // The bars are on the road: they have their own lines and do not part it.
    expect(length(crosswalks)).toBeCloseTo(14, 5)
  })
})

describe('the creases of a drawn thing', () => {
  it('has the four edges of a wall and not the line between its triangles', () => {
    expect(creases(Float32Array.from(wall([0, 0], [4, 0], 0, 3)))).toHaveLength(4 * 6)
  })

  it('has none where one long wall meets several short ones of its own plane', () => {
    const p = [...wall([0, 0], [4, 0], 0, 3), ...wall([0, 0], [1, 0], 3, 4), ...wall([1, 0], [4, 0], 3, 4)]
    const lines = creases(Float32Array.from(p))
    const across = []
    for (let i = 0; i < lines.length; i += 6) if (lines[i + 1] === 3 && lines[i + 4] === 3) across.push(i)
    expect(across).toEqual([])
  })

  it('has a corner of two walls once', () => {
    const lines = creases(Float32Array.from([...wall([0, 0], [4, 0], 0, 3), ...wall([4, 0], [4, 5], 0, 3)]))
    const corners = []
    for (let i = 0; i < lines.length; i += 6) if (lines[i] === 4 && lines[i + 2] === 0 && lines[i + 3] === 4 && lines[i + 5] === 0) corners.push(i) // prettier-ignore
    expect(corners).toHaveLength(1)
  })
})

it('takes a floor’s lines from its walls and not from its furniture', () => {
  const part = (id: string) => ({ id, positions: Float32Array.from(wall([0, 0], [4, 0], 0, 3)) }) as unknown as Part
  expect(indoorLines([part('walls')]).walls?.ends).toHaveLength(4)
  expect(indoorLines([part('desks')]).walls?.ends ?? []).toHaveLength(0)
})

describe('a curve of short straight pieces', () => {
  /** A band of 0.4 m pieces that each turn `turn` degrees from the one before, as a curved rail is drawn. */
  const band = (count: number, turn: number) => {
    const at: XY[] = [[0, 0]]
    for (let i = 0; i < count; i++) {
      const way = (i * turn * Math.PI) / 180
      at.push([at[i][0] + 0.4 * Math.cos(way), at[i][1] + 0.4 * Math.sin(way)])
    }
    return Float32Array.from(at.slice(1).flatMap((to, i) => wall(at[i], to, 1, 1.05)))
  }

  it('is one line, though each piece is shorter than a line has to be', () => {
    const lines = longCreases(band(7, 3), 0.9)
    expect(lines).toHaveLength(2)
    for (const line of lines) expect(line).toHaveLength(8)
  })

  it('is left out where the whole of it is short, or where its pieces turn sharply', () => {
    expect(longCreases(band(2, 3), 0.9)).toHaveLength(0)
    expect(longCreases(band(7, 45), 0.9)).toHaveLength(0)
  })
})
