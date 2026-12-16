import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { stationDiagram } from '../transit/diagram'
import { joinStops, readRoutes, GUIDE } from '../transit/network'
import { alignStreets, foldShortDetours } from './transitAlignments'
import {
  bundleRoutes,
  layoutLanes,
  OVERVIEW_SNAP_METRES,
  STREET_SNAP_METRES,
  STOP_ZOOM,
  STREET_ZOOM,
  transitScale,
  type Point,
} from './transitiveBundling'

const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))
const overview = bundleRoutes(shapes, OVERVIEW_SNAP_METRES)
const hidden = new Set<string>()
const aligned = alignStreets(overview, hidden)
const city = alignStreets(bundleRoutes(shapes.map(foldShortDetours), OVERVIEW_SNAP_METRES), hidden)

describe('Prince George overview geometry', () => {
  it('keeps the full lane order at bends, with no empty slots between routes', () => {
    let shared = 0
    for (const edge of [...aligned, ...city]) {
      if (edge.routes.length > 1) shared++
      const orders = edge.lanes.map((slots) => {
        const ids = [...slots.keys()].sort((a, b) => slots.get(a)! - slots.get(b)!)
        for (let i = 1; i < ids.length; i++) expect(slots.get(ids[i])! - slots.get(ids[i - 1])!).toBe(1)
        if (ids.length === 1) expect(slots.get(ids[0])).toBe(0)
        return ids.join(',')
      })
      expect(new Set(orders).size).toBe(1)
    }
    expect(shared).toBeGreaterThan(300)
  })
  it('folds the 6th Ave detour into 5th Ave until stops are shown', () => {
    const project = ([x, y]: Point) => ({ x: (x + 122.8) * 6540, y: 210 - (y - 53.91) * 11132 })
    const simplified = layoutLanes(city, project, 0, 4, hidden, 500, 500)
    for (const id of ['5', '55']) {
      // The approaches can be rounded, but the block across Alward
      // must remain a single unbroken horizontal stroke.
      const straight = simplified.some(
        (l) =>
          l.id === id &&
          l.points.slice(1).some((b, i) => {
            const a = l.points[i]
            return Math.min(a.x, b.x) < 180 && Math.max(a.x, b.x) > 240 && a.y < 100 && Math.abs(a.y - b.y) < 0.01
          }),
      )
      expect(straight, id).toBe(true)
      const servesAlward = (graph: typeof aligned) =>
        graph.some(
          (edge) =>
            edge.routes.includes(id) && edge.points.some((p) => Math.hypot(project(p).x - 223, project(p).y - 103) < 6),
        )
      expect(servesAlward(city)).toBe(false)
      expect(servesAlward(aligned)).toBe(true)
    }
  })
  it.each([
    { graph: city, level: 'city' },
    { graph: aligned, level: 'stops' },
  ])('keeps 15 and 161 parallel on 15th Ave through the Queensway turn at $level scale', ({ graph }) => {
    const project = ([x, y]: Point) => ({ x: (x + 122.8) * 6540, y: 100 - (y - 53.91) * 11132 })
    const lanes = layoutLanes(graph, project, 0, 4, hidden, 500, 500)
    const rows = ['15', '161'].map((id) => {
      const ys = lanes
        .filter((l) => l.id === id)
        .flatMap((l) => l.points)
        .filter((p) => p.x > 105 && p.x < 265 && p.y > 85 && p.y < 115)
        .map((p) => p.y)
      expect(ys.length).toBeGreaterThan(3)
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.1)
      return ys[0]
    })
    expect(Math.abs(rows[0] - rows[1])).toBeCloseTo(4)
  })
  it('compacts hidden services and centers every route when shown alone', () => {
    for (const { id } of GUIDE) {
      const solo = alignStreets(overview, new Set(GUIDE.filter((r) => r.id !== id).map((r) => r.id)))
      const offsets = solo.flatMap((c) => c.lanes.flatMap((lane) => [...lane.values()]))
      expect(new Set(offsets)).toEqual(new Set([0]))
    }
  })
  it('retains every route across both graph resolutions and transitional zooms', () => {
    const detailed = bundleRoutes(shapes, STREET_SNAP_METRES)
    for (const z of [10, 11, 12, 13, 13.5, 14, 14.49, 14.5, 15, 16, 18]) {
      const { street, spacing } = transitScale(z, 'auto')
      const px = 2 ** (z - 12) * 5825
      const project = ([x, y]: Point) => ({ x: (x + 126.5) * px, y: (55 - y) * px * 1.68 })
      const graph = z >= STREET_ZOOM ? detailed : z < STOP_ZOOM ? city : aligned
      const lanes = layoutLanes(graph, project, street, spacing, hidden, 5 * px, 3 * px)
      expect(new Set(lanes.map((l) => l.id))).toEqual(new Set(GUIDE.map((r) => r.id)))
      expect(lanes.every((l) => l.points.length >= 2 && l.points.every((p) => Number.isFinite(p.x + p.y)))).toBe(true)
    }
  })
})

const { exchanges } = joinStops(
  [],
  JSON.parse(readFileSync('public/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson', 'utf8')),
)

const local = alignStreets(stationDiagram(shapes, exchanges), hidden)
describe.each([
  { level: 'city', graph: alignStreets(stationDiagram(shapes, exchanges, 'city'), hidden, local) },
  { level: 'local', graph: local },
])('Shared lanes at $level scale', ({ graph }) => {
  it('keeps every pair in order through every non-branching junction', () => {
    // At a junction the lanes are read facing outwards on each arm,
    // so an uninterrupted pair appears in opposite orders on the two arms.
    const junctions = new Map<Point, Map<string, number>[]>()
    for (const c of graph) {
      for (const end of [0, -1]) {
        if (end === 0 ? c.startExchange : c.endExchange) continue
        const p = c.diagram.at(end)!
        if (!junctions.has(p)) junctions.set(p, [])
        const dir = end === 0 ? 1 : -1
        junctions.get(p)!.push(new Map([...c.lanes.at(end)!].map(([id, n]) => [id, dir * n])))
      }
    }
    let through = 0
    for (const [point, arms] of junctions) {
      const services = [...new Set(arms.flatMap((a) => [...a.keys()]))]
      for (const [i, a] of services.entries()) {
        for (const b of services.slice(i + 1)) {
          const legs = arms.filter((arm) => arm.has(a) || arm.has(b))
          if (legs.length !== 2 || !legs.every((arm) => arm.has(a) && arm.has(b))) continue
          const orders = legs.map((arm) => Math.sign(arm.get(a)! - arm.get(b)!))
          expect(orders[0], a + '/' + b + ' at ' + point.join(',')).toBe(-orders[1])
          through++
        }
      }
    }
    expect(through).toBeGreaterThan(120)
  })

  it('puts 1/11 on the north side of 5th and 5 on the south side of the eastern fork', () => {
    const order = (target: number) => {
      const c = graph.find(
        (c) =>
          c.diagram.some(
            ([x, y], i, path) =>
              i > 0 && (x - target) * (path[i - 1][0] - target) < 0 && Math.abs(y - 53.92055) < 0.0005,
          ) &&
          c.routes.includes('55') &&
          c.routes.includes('5'),
      )!
      const dir = Math.sign(c.diagram.at(-1)![0] - c.diagram[0][0])
      const slots = c.lanes[0]
      return [...c.routes].sort((a, b) => dir * (slots.get(a)! - slots.get(b)!))
    }
    // Find the eastbound section just before each branch.
    expect(order(-122.792).slice(0, 2).sort()).toEqual(['1', '11'])
    expect(order(-122.762)).toEqual(['55', '5'])
  })

  it('keeps 16 south of the 88/89 turn on Tyner and outside 88 at the Westgate fork', () => {
    const lanes = (routes: string, axis: 0 | 1) => {
      const c = graph.find((c) => c.routes.join(',') === routes)!
      const dir = Math.sign(c.diagram.at(-1)![axis] - c.diagram[0][axis])
      const slots = c.lanes[0]
      return [...c.routes].sort((a, b) => dir * (slots.get(a)! - slots.get(b)!))
    }
    // Eastbound at Baker, then northbound from the Westgate fork.
    expect(lanes('16,19,88,89', 0).slice(-2)).toEqual(['16', '19'])
    expect(lanes('16,19,88', 1)).toEqual(['19', '88', '16'])
  })
})
