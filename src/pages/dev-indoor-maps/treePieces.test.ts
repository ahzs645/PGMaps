import { describe, expect, it } from 'vitest'
import file from './campus-trees.json'
import { fitCampus, original } from './alignment'
import { venueFrame } from './mapFloors'
import { thingVertices } from './standing'
import { treeThing, type CampusTrees, type Tree } from './treePieces'

const { trees } = file as unknown as CampusTrees
const frame = venueFrame('main', fitCampus(original))

describe('the trees', () => {
  it('stand as high and as wide as the survey has them', () => {
    for (const kind of [0, 1, 2]) {
      const tree: Tree = [-122.8138, 53.893, 12, 2.5, kind]
      const v = thingVertices(frame, false, [treeThing(tree, 'simple')], [780], 0)
      const up = Array.from({ length: v.length / 6 }, (_, i) => v[6 * i + 2] / frame.metre)
      const [x] = frame.locate([tree[0], tree[1]], 0)
      const out = Array.from({ length: v.length / 6 }, (_, i) => Math.abs(v[6 * i] - x) / frame.metre)
      expect(Math.max(...up)).toBeCloseTo(792, 1)
      expect(Math.min(...up)).toBeCloseTo(780, 1)
      expect(Math.max(...out)).toBeGreaterThan(2)
      expect(Math.max(...out)).toBeLessThan(2.55)
    }
  })

  it('come from a list with sizes that trees have', () => {
    for (const [lng, lat, height, radius, kind] of trees) {
      expect(Math.abs(lng + 122.814)).toBeLessThan(0.02)
      expect(Math.abs(lat - 53.893)).toBeLessThan(0.02)
      expect(height).toBeGreaterThan(2)
      expect(height).toBeLessThan(45)
      expect(radius).toBeGreaterThan(0.3)
      expect(radius).toBeLessThan(9)
      expect([0, 1, 2]).toContain(kind)
    }
  })

  it('stay light enough for a phone', () => {
    const vertices = thingVertices(
      frame,
      false,
      trees.map((tree) => treeThing(tree, 'real')),
      trees.map(() => 780),
      1,
    )
    expect(vertices.byteLength).toBeLessThan(14e6)
  })
})
