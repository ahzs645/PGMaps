import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { foldShortDetours } from '../lib/transitAlignments'
import type { Point } from '../lib/transitiveBundling'
import { stationDiagram } from './diagram'
import { readRoutes } from './network'
import { diagramJunctions } from './diagramJunctions'

const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))

describe.each([
  { name: 'city', paths: shapes.map(foldShortDetours) },
  { name: 'local', paths: shapes },
])('$name diagram', ({ paths }) => {
  const graph = stationDiagram(paths, [])
  function at(x: number, y: number, metres: number) {
    const nearby = ([lon, lat]: Point) => Math.hypot((lon - x) * 65400, (lat - y) * 111320) < metres
    return graph.filter((c) => c.points.some(nearby))
  }
  it('splits the five bridge services into two distinct arms at N Nechako', () => {
    const junction = at(-122.779, 53.9306, 180)
    expect(junction.map((c) => c.routes.join(',')).sort()).toEqual(['88,89,91,96,97', '88,89,97', '91,96'])
    const ends = junction.map((c) => [c.points[0], c.points.at(-1)])
    expect(ends[0].some((p) => ends.every((pair) => pair.includes(p)))).toBe(true)
  })
  it('bundles both carriageways around Houghtaling and the Croft Road turn', () => {
    for (const [x, y, ids] of [
      [-122.76265, 53.94919, '88,89,97'],
      [-122.7794, 53.98094, '89,97'],
    ] as const) {
      expect(new Set(at(x, y, 140).map((c) => c.routes.join(',')))).toEqual(new Set([ids]))
    }
  })
  it('ends route 91 at Killy Road without drawing the return on top of a terminal loop', () => {
    const end = at(-122.801, 54.01055, 75)
    expect(end).toHaveLength(1)
    expect(end[0].routes).toEqual(['91'])
    expect(end[0].points[0]).not.toEqual(end[0].points.at(-1))
  })
})

it('leaves street geometry and unrelated trips unchanged', () => {
  const coordinates: Point[] = [
    [-122.779, 53.9292],
    [-122.777, 53.9306],
    [-122.782, 53.931],
  ]
  const source = [
    { id: '91', coordinates },
    { id: '10', coordinates },
  ]
  const original = structuredClone(source)
  const simplified = diagramJunctions(source)
  expect(simplified[0].coordinates.length).toBeLessThan(coordinates.length)
  expect(simplified[1]).toEqual(original[1])
  expect(source).toEqual(original)
})
