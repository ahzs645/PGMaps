import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { metresBetween, nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { Sample, Study } from '../surveys'
import { poleSupports, scannedSupports } from './supports'
import {
  CLEARANCE,
  compassWord,
  fallSection,
  nearestWire,
  reachOf,
  reachWords,
  spanTrees,
  towardsWire,
  type SpanTrees,
  type TallTreeData,
  type TallTreePlace,
  type TreeRow,
} from './tallTrees'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const data: TallTreeData = read('./data/tall-trees.json')
const beaverley = scannedSupports(read('../prince-george.json') as Study, data.beaverley)
const mcbride = poleSupports(read('../lidar-sample.json') as Sample, data['mcbride-2021'])
const spansOf = (supports: typeof mcbride) =>
  supports.route.map((_, i) => supports.tallTrees!(i)).filter((span): span is SpanTrees => span !== null)

/** One level wire 12 m up over flat ground, and a tree 9 m to its left. */
const flat = { length: 100, wires: [[0, 0, 112, 112, 0]] as TallTreePlace['spans'][number]['wires'] }
const place = (height: number, foot = 100): TallTreePlace => ({
  tile: '',
  side: 80,
  spans: [
    {
      ...flat,
      seen: 1,
      tallest: height,
      edges: [
        [8, 8, null],
        [null, null, 40],
      ],
      trees: [[-120, 53, 50, -9, foot, height, 1, Array(12).fill(0), Array(24).fill(null)] satisfies TreeRow],
    },
  ],
})

describe('a tree that falls whole from its foot', () => {
  it('reaches a wire when it is as tall as the straight distance to it', () => {
    const near = nearestWire(flat, { along: 50, across: -9, height: 100 })
    expect(near.distance).toBeCloseTo(15, 3)
    expect([near.level, near.up]).toEqual([expect.closeTo(9, 3), expect.closeTo(12, 3)])
    expect(spanTrees(place(15.1), 0, 90)!.trees[0].reach).toBe('touch')
    expect(spanTrees(place(14.9), 0, 90)!.trees[0].reach).toBe('near')
    expect(spanTrees(place(8.9), 0, 90)!.trees[0].reach).toBe('clear')
  })

  it('reaches further from higher ground, and less far from lower', () => {
    const spare = (foot: number) => spanTrees(place(15, foot), 0, 90)!.trees[0].spare
    expect(spare(104)).toBeGreaterThan(spare(100))
    expect(spare(96)).toBeLessThan(spare(100))
  })

  it('finds the low point of a sagging wire, on whichever wire is nearest', () => {
    const wires = [
      [-5, -5, 120, 120, 10],
      [5, 5, 120, 120, 10],
    ] as typeof flat.wires
    const near = nearestWire({ length: 100, wires }, { along: 40, across: 20, height: 100 })
    expect(near.wire).toBe(1)
    // Towards the middle of the span, where it hangs lowest.
    expect(near.along).toBeGreaterThan(40)
    for (let t = 0; t <= 1; t += 0.001) {
      const height = 120 - 40 * t * (1 - t)
      expect(Math.hypot(t * 100 - 40, 15, height - 100)).toBeGreaterThanOrEqual(near.distance - 1e-6)
    }
  })

  it('sorts what it could do by the page’s own limit', () => {
    expect([0, -0.1, -CLEARANCE, -CLEARANCE - 0.1].map(reachOf)).toEqual(['touch', 'near', 'near', 'clear'])
    expect(reachWords({ reach: 'near', spare: -2.04 })).toContain('2.0 m short')
  })

  it('names the sides of the line and leaves out a side with no edge', () => {
    expect([0, 44, 91, -90, 360].map(compassWord)).toEqual(['north', 'north-east', 'east', 'west', 'north'])
    // Heading east, left is north. One reading of three is not an edge.
    expect(spanTrees(place(15), 0, 90)!.strip).toEqual([
      { side: 'north', metres: 8 },
      { side: 'south', metres: null },
    ])
  })

  it('draws the tip coming down on the ground, and the stem through the wire', () => {
    const tree = spanTrees(place(16), 0, 90)!.trees[0]
    const { arc, reached, wires } = fallSection(tree, flat.wires, flat.length)
    expect(arc[0]).toEqual({ x: expect.closeTo(0, 6), y: 16 })
    for (const { x, y } of arc) expect(Math.hypot(x, y)).toBeCloseTo(16, 6)
    expect(Math.hypot(reached.x, reached.y)).toBeCloseTo(16, 6)
    expect(wires).toEqual([{ x: expect.closeTo(9, 3), y: expect.closeTo(12, 3), nearest: true }])
  })
})

describe('the two scans', () => {
  it('uses the limit of the clearance condition', () => {
    const sites = readFileSync(new URL('./sites.ts', import.meta.url), 'utf8')
    expect(sites).toContain(`rule: { direction: 'below', high: ${CLEARANCE},`)
  })

  it('has every scanned span and no other', () => {
    for (const supports of [beaverley, mcbride])
      for (const [i] of supports.route.entries())
        expect(Boolean(supports.tallTrees!(i))).toBe(Boolean(supports.profile!(i)))
  })

  it('puts each tree beside its own span, and its fall towards the wire', () => {
    for (const supports of [beaverley, mcbride])
      for (const [i, span] of spansOf(supports).entries()) {
        const line = [supports.route[i].point, supports.route[i + 1].point]
        for (const tree of span.trees) {
          const off = nearestOnLine(tree.point, line)
          // Within 3 m: the scan's wires hang up to 2 m from the mapped towers.
          expect(Math.abs(off.distance - Math.abs(tree.row[3]))).toBeLessThan(3)
          expect(nearestOnLine(towardsWire(tree, tree.nearest.level), line).distance).toBeLessThan(15)
          expect(metresBetween(tree.point, towardsWire(tree, 10))).toBeCloseTo(10, 1)
        }
      }
  })

  it('finds trees that could reach the poles’ wires, and none at Beaverley', () => {
    expect(spansOf(beaverley).flatMap(({ touch, near }) => [...touch, ...near])).toEqual([])
    for (const { trees } of spansOf(beaverley)) expect(trees).toHaveLength(1)
    const reaching = spansOf(mcbride).map(({ touch }) => touch.length)
    expect(Math.min(...reaching)).toBeGreaterThan(0)
  })

  it('lists no tree taller than the tallest seen, nor more than were seen', () => {
    for (const span of [...spansOf(beaverley), ...spansOf(mcbride)]) {
      expect(span.trees.length).toBeLessThanOrEqual(span.seen)
      for (const { height } of span.trees) expect(height).toBeLessThanOrEqual(span.tallest + 0.05)
      // Read wide enough that no tree this tall could stand outside it and still come close.
      expect(span.tallest + CLEARANCE).toBeLessThan(span.side - 14)
    }
  })
})
