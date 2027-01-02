import { describe, expect, it } from 'vitest'
import type { gridGeometry } from './sceneData'
import {
  assembleLayers,
  columnTriangles,
  cubeTriangles,
  joinLines,
  joinPoints,
  joinTriangles,
  layerAt,
  numberFrom,
  shiftBy,
} from './sceneAssembly'

type Grid = ReturnType<typeof gridGeometry>
const colors = (n: number) => new Uint8Array(3 * n).fill(200)

/** Two neighbouring 1 m columns, 4 m and 2 m tall, standing on zero. */
const surface = {
  positions: Float32Array.of(0.5, 0.5, 2, 1.5, 0.5, 1),
  colors: colors(2),
  columnHeights: Float32Array.of(4, 2),
  voxelSize: 1,
  indices: Uint32Array.of(7, 8),
  lower: 0,
  upper: 4,
} as unknown as Grid
const voxels = {
  positions: Float32Array.of(0.5, 0.5, 0.5, 1.5, 0.5, 0.5, 0.5, 0.5, 1.5),
  colors: colors(3),
  voxelSize: 1,
  indices: Uint32Array.of(3, 4, 9),
  lower: 0,
  upper: 2,
} as unknown as Grid
const points = {
  positions: Float32Array.of(0, 0, 0, 1, 1, 1),
  colors: colors(2),
  indices: Uint32Array.of(40, 41),
}
const heights = (positions: Float32Array) => [...new Set(positions.filter((_, i) => i % 3 === 2))].sort()

describe('assembleLayers', () => {
  it('leaves a single layer in the first slot of the scene', () => {
    expect(assembleLayers(points, null, null)).toMatchObject({ overlay: undefined, triangles: undefined, count: 2 })
    expect(assembleLayers(points, null, null).primary!.positions).toBe(points.positions)
    const alone = assembleLayers(null, null, surface)
    expect(alone.primary).toMatchObject({ voxelSize: 1, columnHeights: surface.columnHeights })
    expect(assembleLayers(null, null, null)).toMatchObject({ primary: null, layers: [], count: 0 })
  })

  it('gives every item of every layer its own pick number', () => {
    const { primary, overlay, triangles, layers, count } = assembleLayers(points, voxels, surface)
    expect(primary!.positions).toBe(voxels.positions)
    expect(overlay!.positions).toBe(points.positions)
    expect(count).toBe(7)
    const picks = [0, 1, 2, ...overlay!.pickIndices!, ...new Set(triangles!.pickIndices!)]
    expect(picks.map((index) => layerAt(layers, index))).toEqual([
      { kind: 'voxels', item: 3 },
      { kind: 'voxels', item: 4 },
      { kind: 'voxels', item: 9 },
      { kind: 'points', item: 40 },
      { kind: 'points', item: 41 },
      { kind: 'surface', item: 7 },
      { kind: 'surface', item: 8 },
    ])
    expect(layerAt(layers, count)).toBeNull()
  })
})

describe('columnTriangles', () => {
  it('draws tops and the step between neighbours, and closes the edge only with a skirt', () => {
    // Two tops and one step of two triangles each. Nothing reaches the ground.
    const open = columnTriangles(surface, 0, false)
    expect(open.positions).toHaveLength(3 * 6 * 3)
    expect(heights(open.positions)).toEqual([2, 4])
    const closed = columnTriangles(surface, 0, true)
    expect(heights(closed.positions)).toEqual([0, 2, 4])
    expect(closed.pickIndices).toHaveLength(closed.positions.length / 9)
  })

  it('never joins cells of different sheets that share a position', () => {
    const stacked = {
      ...surface,
      positions: Float32Array.of(0.5, 0.5, 20, 1.5, 0.5, 2),
      columnHeights: Float32Array.of(2, 2),
    }
    // As one sheet the first cell drops 18 m to its neighbour. As two sheets each keeps its own 2 m sides.
    const drop = (g: { positions: Float32Array }, sheetTop: number) =>
      g.positions.some((z, i) => i % 3 === 2 && z < sheetTop && z > 3)
    expect(heights(columnTriangles(stacked, 0, true, [0, 1]).positions)).toEqual([1, 19, 21, 3].sort())
    expect(drop(columnTriangles(stacked, 0, false, [0, 1]), 21)).toBe(false)
  })
})

it('moves and joins meshes without changing the originals or making guides pickable', () => {
  const mesh = columnTriangles(surface, 0, false)
  const before = mesh.positions.slice()
  const moved = shiftBy(mesh, [10, 20, -30], 100)
  expect(mesh.positions).toEqual(before)
  expect(moved.positions.slice(0, 3)).toEqual(Float32Array.of(before[0] + 10, before[1] + 20, before[2] - 30))
  expect(Math.min(...moved.pickIndices!)).toBe(100)
  const sheet = { positions: new Float32Array(9), colors: new Uint8Array(9) }
  expect(joinTriangles(undefined, sheet)).toBe(sheet)
  const joined = joinTriangles(sheet, moved)!
  expect(joined.pickIndices![0]).toBe(-1)
  expect(joined.pickIndices![1]).toBe(100)
  const line = { positions: new Float32Array(6), colors: new Uint8Array(6) }
  expect(joinLines(line, undefined)).toBe(line)
  expect(joinLines(line, line).positions).toHaveLength(12)
})

describe('layers from outside the returns', () => {
  const cubes = Float32Array.of(0.5, 0.5, 0.5, 1.5, 0.5, 0.5)
  it('leaves out the faces between two cubes and keeps one pick per cube', () => {
    const mesh = cubeTriangles(cubes, colors(2), 1)
    expect(mesh.positions.length / 9).toBe(2 * 10)
    expect([...new Set(mesh.pickIndices)]).toEqual([0, 1])
    expect(Math.max(...mesh.positions.filter((_, i) => i % 3 === 0))).toBe(2)
  })
  it('keeps every face of cubes drawn smaller than their cell', () => {
    expect(cubeTriangles(cubes, colors(2), 1, 0.5).positions.length / 9).toBe(2 * 12)
  })
  it('shows the faces between cubes that are lifted apart, but not within a column', () => {
    const column = Float32Array.of(...cubes, 0.5, 0.5, 1.5)
    const level = cubeTriangles(column, colors(3), 1, 1, Float32Array.of(2, 2, 2))
    expect(level.positions.length / 9).toBe(2 * 14)
    const step = cubeTriangles(column, colors(3), 1, 1, Float32Array.of(0, 0.5, 0))
    expect(step.positions.length / 9).toBe(2 * 16)
    const heights = step.positions.filter((_, i) => i % 3 === 2)
    expect([Math.min(...heights), Math.max(...heights)]).toEqual([0, 2])
    expect(heights).toContain(1.5)
  })
  it('handles cubes too far apart for a grid of cells', () => {
    const far = Float32Array.of(...cubes, 4000.5, 4000.5, 4000.5)
    expect(cubeTriangles(far, colors(3), 1).positions.length / 9).toBe(2 * 16)
  })
  it('moves picks into a block without touching the unpickable ones', () => {
    const line = { positions: new Float32Array(12), colors: colors(4), pickIndices: Int32Array.of(-1, 3) }
    const moved = numberFrom(line, 100)
    expect([...moved.pickIndices!]).toEqual([-1, 103])
    expect(moved.positions).toBe(line.positions)
    expect([...joinLines({ positions: new Float32Array(6), colors: colors(2) }, moved).pickIndices!]).toEqual([
      -1, -1, 103,
    ])
  })
  it('joins points and marks the ones without numbers', () => {
    const a = { positions: new Float32Array(3), colors: colors(1) }
    const b = { positions: new Float32Array(3), colors: colors(1), pickIndices: Int32Array.of(5) }
    expect([...joinPoints(a, undefined, b)!.pickIndices!]).toEqual([-1, 5])
  })
})
