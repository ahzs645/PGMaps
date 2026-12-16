import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Point } from '../lib/transitiveBundling'
import { stationDiagram } from './diagram'
import { joinStops, readRoutes } from './network'

const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))
const { exchanges } = joinStops(
  [],
  JSON.parse(readFileSync('public/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson', 'utf8')),
)
const near =
  (longitude: number, latitude: number) =>
  ([x, y]: Point) =>
    Math.hypot((x - longitude) * 65400, (y - latitude) * 111320) < 80

describe.each(['city', 'local'] as const)('%s Queensway diagram', (level) => {
  const graph = stationDiagram(shapes, exchanges, level)
  const shared = graph.filter((c) => c.routes.includes('46') && c.routes.includes('47'))

  it('keeps both services together through the turn from Winnipeg onto 17th', () => {
    const corner = near(-122.764, 53.9084)
    const approaches = graph.filter((c) => [c.points[0], c.points.at(-1)!].some(corner))
    expect(approaches.map((c) => c.routes.join(',')).sort()).toEqual(['12', '12,46,47', '46,47'])
  })
  it('draws a single pair of lanes from Patricia through Gorse to 20th', () => {
    const approach = shared.find(
      (c) => c.points.some(near(-122.7484, 53.9117)) && c.points.some(near(-122.7423, 53.9055)),
    )
    expect(approach?.points.some(near(-122.743, 53.9128))).toBe(true)
    expect(approach?.points.some(near(-122.738, 53.9105))).toBe(true)
  })
  it('preserves the real loop at 20th and separate Moyie and Queensway branches', () => {
    const loop = shared.find((c) => c.points[0] === c.points.at(-1) && c.points.some(near(-122.7423, 53.9055)))
    expect(loop?.points.some(near(-122.7509, 53.9084))).toBe(true)
    const branches = graph.filter(
      (c) => c.points.some(near(-122.7414, 53.8968)) && c.points.some(near(-122.7475, 53.8932)),
    )
    expect(branches.map((c) => c.routes.join(',')).sort()).toEqual(['46', '47'])
  })
})
