import { describe, expect, it } from 'vitest'
import { exampleModel } from './example'
import { rings, structureGeometry, treeBox } from './geometry'
import { FORMAT, MAX_BYTES, parseStructure, orderTrees, matches, supports, type XYZ } from './model'

/** Moves the fixture's projected coordinates to a plot's local metres. */
const NEAR_ORIGIN: XYZ = [-600000, -5900000, 0]
const root = { id: 0, parent: null, radius: 0.5, start: [600000, 5900000, 0], end: [600000, 5900000, 3] }
const child = { id: 1, parent: 0, radius: 0.25, start: root.end, end: [600003, 5900004, 3] }
const mesh = {
  vertices: [
    [0, 0, 0],
    [0, 0, 4],
    [0, 3, 0],
  ],
  faces: [[0, 1, 2]],
}
const documentWith = (...trees: unknown[]) => ({ format: FORMAT, units: 'm', source: 'Validation fixture', trees })
const cylinderTree = { id: '10', cylinders: [child, root], metrics: { dbhCm: 82, branchAngle: 90 } }
const meshTree = { id: '2', mesh }
const [qsm, surface] = parseStructure(documentWith(cylinderTree, meshTree)).trees

describe('local branch model contract', () => {
  it('follows unordered parent IDs including zero, sums only cylinders and keeps missing measurements distinct', () => {
    expect(qsm.values.volume).toBeCloseTo(Math.PI * (0.25 * 3 + 0.0625 * 5), 12)
    expect(qsm.values).toMatchObject({
      cylinders: 2,
      faces: 0,
      baseX: 600000,
      baseY: 5900000,
      baseZ: 0,
      diameter: 100,
      length: 8,
      dbhCm: 82,
      branchAngle: 90,
      height: 3,
      area: null,
    })
    expect(surface.values).toMatchObject({
      height: 4,
      faces: 1,
      area: 6,
      volume: null,
      dbhCm: null,
      diameter: null,
      baseZ: null,
    })
    expect(supports(surface, 'mesh')).toBe(true)
    expect(supports(surface, 'axes')).toBe(false)
    expect(supports(qsm, 'mesh')).toBe(false)
  })
  it('rejects ambiguous, disconnected or cyclic trees', () => {
    const read = (...cylinders: unknown[]) => parseStructure(documentWith({ id: 1, cylinders }))
    expect(() => read(root, root)).toThrow(/duplicate/)
    expect(() => read({ ...root, parent: 1 })).toThrow(/root/)
    expect(() => read(root, { ...child, parent: 9 })).toThrow(/unknown parent/)
    expect(() => read(root, { ...child, parent: 2 }, { ...child, id: 2, parent: 1 })).toThrow(/cycle/)
    expect(() => parseStructure(documentWith(cylinderTree, { id: 10, mesh }))).toThrow(/Duplicate tree/)
    expect(() => parseStructure(documentWith({ id: 1 }))).toThrow(/cylinders or an indexed mesh/)
  })
  it('validates dimensions, units and bounded geometry before rendering', () => {
    const cylinder = (patch: object) => () =>
      parseStructure(documentWith({ id: 1, cylinders: [{ ...root, ...patch }] }))
    expect(cylinder({ start: root.end })).toThrow(/length/)
    expect(cylinder({ end: [0, 1] })).toThrow(/three numbers/)
    expect(cylinder({ radius: -1 })).toThrow(/positive radius/)
    expect(cylinder({ radius: Infinity })).toThrow(/finite/)
    expect(() => parseStructure({ ...documentWith(cylinderTree), units: 'feet' })).toThrow(/units/)
    expect(() => parseStructure(documentWith({ id: 1, cylinders: Array(12001).fill(root) }))).toThrow(/12,000/)
    expect(() => parseStructure(documentWith({ ...meshTree, metrics: { dbhCm: 0 } }))).toThrow(/dbhCm/)
    const withFaces = (faces: number[][]) => () =>
      parseStructure(documentWith({ id: 'mesh', mesh: { ...mesh, faces } }))
    expect(withFaces([[0, 1, 3]])).toThrow(/index/)
    expect(withFaces([[0, 0, 1]])).toThrow(/degenerate/)
    expect(withFaces([[0, 1, 1.5]])).toThrow(/index/)
  })
  it('sorts IDs naturally and nulls last, combining inclusive limits at source precision', () => {
    expect(orderTrees([qsm, surface], { field: 'id', descending: false })[0]).toBe(surface)
    for (const descending of [true, false])
      expect(orderTrees([surface, qsm], { field: 'volume', descending })[1]).toBe(surface)
    expect(matches(qsm, { height: [3, 3], baseZ: [null, 0], volume: [qsm.values.volume, null] })).toBe(true)
    expect(matches(qsm, { height: [3, 3], volume: [qsm.values.volume! + 1e-6, null] })).toBe(false)
    expect(matches(surface, { volume: [0, null] })).toBe(false)
  })
})
describe('branch model rendering', () => {
  it('tessellates closed cylinders perpendicular to vertical and inclined axes', () => {
    for (const c of qsm.cylinders) {
      const { start, end, axis } = rings(c, 12)
      for (const [ring, center] of [
        [start, c.start],
        [end, c.end],
      ] as const) {
        for (const vertex of ring) {
          const delta = vertex.map((n, i) => n - center[i])
          expect(Math.hypot(...delta)).toBeCloseTo(c.radius, 8)
          expect(delta.reduce((a, n, i) => a + n * axis[i], 0)).toBeCloseTo(0, 8)
        }
      }
    }
    const s = structureGeometry([qsm], 'cylinders', NEAR_ORIGIN, { tree: qsm, index: 0 })!
    expect(s.triangles!.pickIndices.length).toBe(2 * 12 * 4)
    expect([s.triangles!.pickIndices[0], s.triangles!.pickIndices[48]]).toEqual([0, 1])
    expect(s.parts[1]).toEqual({ tree: qsm, index: 1 })
    expect(s.triangles!.colors.length).toBe(s.triangles!.positions.length)
    expect(s.triangles!.positions.every((n) => Math.abs(n) < 10)).toBe(true)
    // The picked part gets a box, which cannot be picked itself.
    expect(s.lines!.positions).toHaveLength(12 * 6)
    expect(s.lines!.pickIndices?.every((n) => n === -1) ?? true).toBe(true)
    expect(structureGeometry([qsm], 'cylinders', NEAR_ORIGIN, { tree: qsm, index: null })!.lines).toBeUndefined()
  })
  it('links each axis and indexed triangle to its original part, counting from zero', () => {
    const axes = structureGeometry([qsm], 'axes', NEAR_ORIGIN, null)!
    expect(axes.lines!.pickIndices).toEqual(new Int32Array([0, 1]))
    expect(axes.lines!.positions.length).toBe(12)
    expect(axes.triangles).toBeUndefined()
    const marked = structureGeometry([qsm], 'axes', NEAR_ORIGIN, { tree: qsm, index: 1 })!
    expect([...marked.lines!.pickIndices!].filter((n) => n >= 0)).toEqual([0, 1])
    const faces = structureGeometry([surface], 'mesh', [0, 0, 0], { tree: surface, index: 0 })!
    expect(faces.triangles!.pickIndices).toEqual(new Int32Array([0]))
    expect(faces.triangles!.positions.length).toBe(9)
    expect(faces.parts[0]).toEqual({ tree: surface, index: 0 })
    expect(structureGeometry([], 'mesh', [0, 0, 0], null)).toBeNull()
  })
  it('round trips the downloadable teaching models and keeps all three products finite and framed', () => {
    const json = JSON.stringify(exampleModel())
    expect(json.length).toBeLessThan(MAX_BYTES)
    const { trees, synthetic } = parseStructure(JSON.parse(json))
    expect(synthetic).toBe(true)
    expect(trees).toHaveLength(3)
    const box = treeBox(trees)
    for (const mode of ['axes', 'mesh', 'cylinders'] as const) {
      const g = structureGeometry(trees, mode, [0, 0, 0], null)!
      expect(g.parts.length).toBeGreaterThan(300)
      for (const geom of [g.lines, g.triangles]) {
        if (!geom) continue
        expect(geom.positions.every((n, i) => n >= box[i % 3] - 1e-5 && n <= box[3 + (i % 3)] + 1e-5)).toBe(true)
        expect(geom.pickIndices!.every((n) => n >= 0 && n < g.parts.length)).toBe(true)
      }
    }
  })
  it('retains millimetric features in a projected coordinate system', () => {
    const end: XYZ = [600000.001, 5900000, 0]
    const tree = parseStructure(documentWith({ id: 0, cylinders: [{ ...root, end, radius: 0.0001 }] })).trees[0]
    const g = structureGeometry([tree], 'axes', NEAR_ORIGIN, null)!
    expect(g.lines!.positions[3] - g.lines!.positions[0]).toBeCloseTo(0.001, 8)
  })
})
