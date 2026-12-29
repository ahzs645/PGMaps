import { describe, expect, it } from 'vitest'
import {
  bundleRoutes,
  layoutLanes,
  interpolatePaths,
  transitScale,
  type Point,
  type RouteInput,
} from './transitiveBundling'

const a: Point = [0, 0],
  b: Point = [0.001, 0],
  c: Point = [0.002, 0],
  d: Point = [0.003, 0]
const project = ([x, y]: Point) => ({ x: x * 100000, y: 100 - y * 100000 })
const path = (id: string, ...coordinates: Point[]): RouteInput => ({ id, coordinates })
const lanes = (routes: RouteInput[], hidden: string[] = []) =>
  layoutLanes(bundleRoutes(routes), project, 1, 6, new Set(hidden), 500, 500)

describe('transit alignment bundles', () => {
  it('splits a coarser shape and merges duplicate and reverse trips only where they overlap', () => {
    const shapes = [path('5', a, d), path('55', c, b), path('55', b, c)]
    const graph = bundleRoutes(shapes)
    expect(graph).toHaveLength(3)
    expect(graph.find((edge) => edge.routes.length === 2)).toMatchObject({ routes: ['5', '55'], points: [b, c] })
    expect(graph.filter((edge) => edge.routes.length === 1).map((edge) => edge.routes)).toEqual([['5'], ['5']])
    expect(lanes(shapes, ['55']).every((edge) => edge.points.every((p) => p.y === 100))).toBe(true)
  })
  it('keeps lanes parallel through a crossing and recomputes spacing when a member is hidden', () => {
    const shapes = [path('5', a, c), path('55', c, a), path('15', [0.001, 0.001], b, [0.001, -0.001])]
    const drawn = lanes(shapes)
    for (const [id, y] of [
      ['5', 97],
      ['55', 103],
    ] as const) {
      const pieces = drawn.filter((line) => line.id === id)
      expect(pieces).toHaveLength(2)
      expect(pieces.every((line) => line.points.every((p) => p.y === y))).toBe(true)
    }
    expect(drawn.filter((line) => line.id === '15').every((line) => line.points.every((p) => p.x === 100))).toBe(true)
    expect(lanes(shapes, ['5', '15', '55'])).toEqual([])
  })
  it('connects the same service at a branch without sending a solo road into another lane', () => {
    const drawn = lanes([path('1', a, b, c), path('11', a, b, [0.001, 0.001])])
    const one = drawn.filter((line) => line.id === '1')
    expect(one[0].points.at(-1)).toEqual(one[1].points[0])
    expect(one[1].points.at(-1)).toEqual(project(c))
  })
  it('preserves closed loops and ignores zero-length edges', () => {
    const [loop] = bundleRoutes([path('1', a, a, b, [0.001, 0.001], a)])
    expect(loop.points).toHaveLength(4)
    expect(loop.points[0]).toEqual(loop.points.at(-1))
    expect(bundleRoutes([path('1', a, a)])).toEqual([])
  })
  it('keeps branch ends fixed throughout the diagram to street transition', () => {
    const [edge] = bundleRoutes([path('10', a, [0.001, 0.0002], c)])
    expect(interpolatePaths(edge.diagram.map(project), edge.points.map(project), 0)).toEqual([project(a), project(c)])
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const points = interpolatePaths(edge.diagram.map(project), edge.points.map(project), t)
      expect(points[0]).toEqual(project(a))
      expect(points.at(-1)).toEqual(project(c))
      expect(points[1].y).toBeCloseTo(100 - 20 * t)
    }
  })
  it('scales line weight and stop detail independently of the shape override', () => {
    expect(transitScale(11, 'auto')).toMatchObject({ street: 0, stops: false, stopNames: false })
    expect(transitScale(14, 'auto')).toMatchObject({ street: 0.5, stops: true, stopNames: false })
    expect(transitScale(16, 'auto')).toMatchObject({ street: 1, stops: true, stopNames: true })
    expect(transitScale(16, 'diagram').street).toBe(0)
    expect(transitScale(10, 'streets').street).toBe(1)
    expect(transitScale(16, 'auto').width).toBeGreaterThan(transitScale(11, 'auto').width)
  })
})
