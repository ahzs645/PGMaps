import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { alignStreets } from '../lib/transitAlignments'
import { layoutLanes, STREET_ZOOM, transitScale, type Pixel, type Point } from '../lib/transitiveBundling'
import { LOCAL_ZOOM, stationDiagram } from './diagram'
import { streetNetwork } from './streetNetwork'
import { joinStops, readRoutes } from './network'

const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))
const { exchanges } = joinStops(
  [],
  JSON.parse(readFileSync('public/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson', 'utf8')),
)
const hidden = new Set<string>()
const local = alignStreets(stationDiagram(shapes, exchanges), hidden)
const city = alignStreets(stationDiagram(shapes, exchanges, 'city'), hidden, local)
const roads = streetNetwork(shapes, hidden)

function render(zoom: number) {
  const { street, spacing } = transitScale(zoom, 'auto')
  const factor = (2 ** zoom * 512) / 360
  const rad = Math.PI / 180
  const project = ([x, y]: Point) => ({
    x: (x + 129) * factor,
    y: (68 - Math.asinh(Math.tan(y * rad)) / rad) * factor,
  })
  const graph = zoom < LOCAL_ZOOM ? city : zoom < STREET_ZOOM ? local : roads(zoom)
  const lines = layoutLanes(graph, project, street, spacing, hidden, factor * 12, factor * 12)
  return { lines, spacing, project, graph }
}

function distanceToSegment(px: number, py: number, a: Pixel, x: number, y: number) {
  const dx = px - a.x,
    dy = py - a.y
  const t = Math.max(0, Math.min(1, (dx * x + dy * y) / (x * x + y * y || 1)))
  return Math.hypot(dx - t * x, dy - t * y)
}

// Check both directions. Sampling the inside alone misses wedges on the
// outside of a tight bend. Including each tip catches unequal corner radii.
function gapRange(zoom: number, [lon, lat]: Point, radius: number, ids: string[]) {
  const { lines, spacing, project } = render(zoom)
  const center = project([lon, lat])
  const limit = project([lon + radius / 65400, lat]).x - center.x
  const pair = ids.map((id) =>
    lines
      .filter((l) => l.id === id)
      .flatMap(({ points }) =>
        points.slice(1).map((b, i) => {
          const a = points[i],
            x = b.x - a.x,
            y = b.y - a.y
          return { a, x, y, length: Math.hypot(x, y) }
        }),
      ),
  )
  let min = Infinity,
    max = 0
  for (const [i, segments] of pair.entries()) {
    for (const { a, x, y, length } of segments) {
      if (Math.hypot(a.x - center.x, a.y - center.y) > limit + length) continue
      const n = Math.max(1, Math.ceil(length / spacing))
      for (let j = 0; j <= n; j++) {
        const px = a.x + (x * j) / n,
          py = a.y + (y * j) / n
        if (Math.hypot(px - center.x, py - center.y) > limit) continue
        let nearest = Infinity
        for (const b of pair[1 - i]) nearest = Math.min(nearest, distanceToSegment(px, py, b.a, b.x, b.y))
        min = Math.min(min, nearest / spacing)
        max = Math.max(max, nearest / spacing)
      }
    }
  }
  expect(max).toBeGreaterThan(0)
  return { min, max }
}

describe('projected transit diagram', () => {
  it.each([11, 12.5, 13, 13.27, 13.5, 13.84, 13.99, 14, 14.5, 15, 16])(
    'keeps paired lines touching through both bends at zoom %s',
    (z) => {
      for (const gap of [
        gapRange(z, [-122.758, 53.89765], 365, ['5', '55']),
        gapRange(z, [-122.8158, 53.9238], 423, ['1', '11']),
      ]) {
        expect(gap.min).toBeGreaterThan(0.96)
        expect(gap.max).toBeLessThan(1.04)
      }
    },
  )

  it.each([11, 12.3, 12.55, 13.48, 14, 14.8])('keeps the shared turns at Tabor and Massey together at zoom %s', (z) => {
    for (const gap of [
      gapRange(z, [-122.80714, 53.91044], 200, ['1', '11']),
      gapRange(z, [-122.80714, 53.91044], 200, ['5', '55']),
      gapRange(z, [-122.78996, 53.89946], 250, ['46', '47']),
    ]) {
      expect(gap.min).toBeGreaterThan(0.96)
      expect(gap.max).toBeLessThan(1.04)
    }
    // At Ospika and Massey the 5/55 side road meets a four-lane turn.
    // Measure across all four colours at the middle of that turn.
    const { lines, spacing, project } = render(z)
    const center = project([-122.78996, 53.89946])
    const apex = ['46', '47', '55', '5'].map((id) => {
      const tips = lines
        .filter((l) => l.id === id)
        .flatMap((l) => [l.points[0], l.points.at(-1)!])
        .filter((p) => Math.hypot(p.x - center.x, p.y - center.y) < 6 * spacing)
      const turn = tips.find((p, i) => tips.slice(i + 1).some((q) => p.x === q.x && p.y === q.y))
      expect(turn, id).toBeDefined()
      return turn!
    })
    for (const [i, p] of apex.slice(1).entries()) {
      expect(Math.hypot(p.x - apex[i].x, p.y - apex[i].y) / spacing).toBeCloseTo(1, 2)
    }
  })

  it.each([10.5, 11.75, 12.3, 13.3, 14, 14.9, 15, 16, 18])('lands every branch on its own colour at zoom %s', (z) => {
    const { lines, graph, spacing } = render(z)
    // The graph has no hidden services and the whole system is projected.
    // An end can meet another tip or the middle of a curved through line.
    type End = { tip: Pixel; points: Pixel[] }
    const nodes = new Map<Point, Map<string, End[]>>()
    let index = 0
    for (const c of graph) {
      for (const id of c.routes) {
        const { points } = lines[index++]
        for (const end of [0, -1]) {
          const node = c.points.at(end)!
          if (!nodes.has(node)) nodes.set(node, new Map())
          const routes = nodes.get(node)!
          if (!routes.has(id)) routes.set(id, [])
          routes.get(id)!.push({ tip: points.at(end)!, points })
        }
      }
    }
    expect(index).toBe(lines.length)
    for (const [node, routes] of nodes) {
      for (const [id, ends] of routes) {
        if (ends.length < 2) continue
        for (const end of ends) {
          const p = end.tip
          let nearest = Infinity
          for (const e of ends) {
            if (e === end) continue
            for (let i = 1; i < e.points.length; i++) {
              const a = e.points[i - 1],
                b = e.points[i]
              nearest = Math.min(nearest, distanceToSegment(p.x, p.y, a, b.x - a.x, b.y - a.y))
            }
          }
          expect(nearest, id + ' at ' + node.join(',')).toBeLessThan(spacing * 0.5)
        }
      }
    }
  })

  it('only marks real ends of the diagram when a turnback comes into view', () => {
    const { spacing } = transitScale(12.5, 'auto')
    const terminals: string[] = []
    const project = ([x, y]: Point) => ({ x: 180 + (x + 122.7653) * 8200, y: 180 + (53.88405 - y) * 13900 })
    layoutLanes(city, project, 0, spacing, hidden, 360, 360, undefined, (_node, ids, p) => {
      if (p.x >= 0 && p.y >= 0 && p.x < 360 && p.y < 360) terminals.push(ids.join('/'))
    })
    // The junction with 46/47 just up the road is not a terminus.
    expect(terminals).toEqual(['5/55'])
  })

  it.each([12.5, 13.5, 13.99, 14, 14.5, 15])(
    'keeps 5 and 55 apart as their Downtown streets separate at zoom %s',
    (z) => {
      const gap = gapRange(z, [-122.7603, 53.92055], 290, ['5', '55'])
      expect(gap.min).toBeGreaterThan(0.96)
      if (z < LOCAL_ZOOM) expect(gap.max).toBeLessThan(1.04)
      else expect(gap.max).toBeGreaterThan(2)
    },
  )

  it.each([10.5, 11, 11.75, 12, 12.5, 13, 13.75, 14.5, 14.9])(
    'checks every long shared segment for overpainting at zoom %s',
    (z) => {
      const { lines, spacing } = render(z)
      // Compare the centre-to-centre distance at both ends of the common
      // interval. A short intersection is fine. Two colours sharing less
      // than 70% of a lane pitch over three line widths is a visible loss.
      const minRun = spacing * 3
      const segments = lines
        .flatMap(({ id, points }) =>
          points.slice(1).map((b, i) => {
            const a = points[i]
            const length = Math.hypot(b.x - a.x, b.y - a.y)
            const dx = (b.x - a.x) / (length || 1),
              dy = (b.y - a.y) / (length || 1)
            return { id, a, b, length, dx, dy, left: Math.min(a.x, b.x), right: Math.max(a.x, b.x) }
          }),
        )
        .filter((s) => s.length > minRun)
        .sort((a, b) => a.left - b.left)
      const overlaps: string[] = []
      for (const [i, u] of segments.entries()) {
        const along = (p: Pixel) => (p.x - u.a.x) * u.dx + (p.y - u.a.y) * u.dy
        for (let j = i + 1; j < segments.length; j++) {
          const v = segments[j]
          if (v.left > u.right + spacing) break
          const dot = u.dx * v.dx + u.dy * v.dy
          if (u.id === v.id || Math.abs(dot) < 0.94) continue
          const a = along(v.a),
            b = along(v.b)
          const start = Math.max(0, Math.min(a, b)),
            end = Math.min(u.length, Math.max(a, b))
          if (end - start < minRun) continue
          const gap = (t: number) =>
            Math.abs((v.a.x - u.a.x + (v.dx * (t - a)) / dot) * u.dy - (v.a.y - u.a.y + (v.dy * (t - a)) / dot) * u.dx)
          if (Math.max(gap(start), gap(end)) < 0.7 * spacing)
            overlaps.push(`${u.id} / ${v.id} for ${(end - start).toFixed(1)} px`)
        }
      }
      expect(overlaps).toEqual([])
    },
  )

  it.each([12.5, 13, 13.75, 14.5])('separates the two turns at 5th and Tabor at zoom %s', (z) => {
    const { lines, project, spacing } = render(z)
    const center = project([-122.80732, 53.92056])
    const localPoints = (ids: string[]) =>
      lines
        .filter((l) => ids.includes(l.id))
        .flatMap((l) => l.points)
        .filter((p) => Math.hypot(p.x - center.x, p.y - center.y) < spacing * 6)
    const heritage = localPoints(['1', '11']),
      fifth = localPoints(['5', '55'])
    expect(heritage.length).toBeGreaterThan(0)
    expect(fifth.length).toBeGreaterThan(0)
    let shortest = Infinity
    for (const a of heritage) for (const b of fifth) shortest = Math.min(shortest, Math.hypot(a.x - b.x, a.y - b.y))
    expect(shortest).toBeGreaterThan(spacing)
  })
})
