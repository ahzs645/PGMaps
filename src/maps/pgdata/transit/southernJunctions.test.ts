import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { alignStreets, foldShortDetours } from '../lib/transitAlignments'
import { layoutLanes, transitScale, type Point } from '../lib/transitiveBundling'
import { stationDiagram } from './diagram'
import { joinStops, readRoutes } from './network'

const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))
const { exchanges } = joinStops(
  [],
  JSON.parse(readFileSync('public/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson', 'utf8')),
)

describe.each([
  { level: 'city', zoom: 12.5, routes: shapes.map(foldShortDetours) },
  { level: 'local', zoom: 13.75, routes: shapes },
])('$level southern diagram', ({ routes, zoom }) => {
  const graph = stationDiagram(routes, exchanges)
  function approaches(longitude: number, latitude: number, metres = 100) {
    const near = ([x, y]: Point) => Math.hypot((x - longitude) * 65400, (y - latitude) * 111320) < metres
    return graph
      .filter((c) => near(c.points[0]) || near(c.points.at(-1)!))
      .map((c) => c.routes.join(','))
      .sort()
  }

  it('keeps 161 turning at 18th and the four local routes together through the CNC stop', () => {
    expect(approaches(-122.7859, 53.9073)).toEqual(['161', '46,47,88,89', '46,47,88,89,161'])
    expect(approaches(-122.7858, 53.9052, 160)).toEqual([])
  })

  it('leaves all four lanes straight as 161 exits east at 18th Avenue', () => {
    const hidden = new Set<string>()
    const { street, spacing } = transitScale(zoom, 'auto')
    const px = (2 ** zoom * 512) / 360 / 65400
    const project = ([x, y]: Point) => ({
      x: 300 + (x + 122.7866) * 65400 * px,
      y: 300 + (53.9073 - y) * 111320 * px,
    })
    const lanes = layoutLanes(alignStreets(graph, hidden), project, street, spacing, hidden, 600, 600)

    // Sample the actual projected strokes across Nicholson Street on each side
    // of the junction. Duplicate spurs and hidden lanes both break this check.
    function across(metresSouth: number) {
      const y = 300 + metresSouth * px
      const row: { id: string; x: number }[] = []
      for (const { id, points } of lanes) {
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1],
            b = points[i]
          if (a.y < y === b.y < y) continue
          const x = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)
          if (Math.abs(x - 300) < 150 * px) row.push({ id, x })
        }
      }
      return row.sort((a, b) => a.x - b.x)
    }

    const north = across(-160)
    const south = across(200)
    expect(north.at(-1)?.id).toBe('161')
    expect(south.map((p) => p.id).sort()).toEqual(['46', '47', '88', '89'])
    expect(north.slice(0, -1).map((p) => p.id)).toEqual(south.map((p) => p.id))
    for (const [i, p] of south.entries()) {
      expect(Math.abs(north[i].x - p.x)).toBeLessThan(0.5)
      expect(north[i + 1].x - north[i].x).toBeCloseTo(spacing, 1)
    }
  })

  it('splits the Pine Centre approach once at Ospika and preserves each Ferry Avenue turn', () => {
    expect(approaches(-122.7907, 53.8991, 175)).toEqual(['5,46,47,55', '5,46,47,55', '5,55'])
    expect(approaches(-122.7674, 53.8888)).toEqual(['12,161', '12,46,47,161', '5,46,47,55', '5,55,161'])
  })

  it('keeps Bear Road together between Westgate and Kimball without losing the Tony Road branch', () => {
    const bear = graph.filter((c) => c.routes.join(',') === '12,88,161')
    expect(bear).toHaveLength(2)
    expect(bear.some((c) => c.startExchange === 'Westgate' || c.endExchange === 'Westgate')).toBe(true)
    expect(approaches(-122.8096, 53.8588)).toEqual(['12', '12,88,161', '12,88,161'])
    expect(approaches(-122.8159, 53.8581)).toEqual(['12,161', '12,88,161'])
    expect(approaches(-122.8235, 53.8499, 160)).toEqual(['12', '12', '12,161', '12,161'])
  })
})
