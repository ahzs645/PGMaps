import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { alignStreets } from '../lib/transitAlignments'
import { layoutLanes, transitScale, type Point } from '../lib/transitiveBundling'
import { stationDiagram } from './diagram'
import { exchangeLetters, GUIDE, joinStops, readRoutes } from './network'

const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))
const { exchanges } = joinStops(
  [],
  JSON.parse(readFileSync('public/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson', 'utf8')),
)
const all = new Set<string>()

describe.each([
  { level: 'city', graph: stationDiagram(shapes, exchanges, 'city'), z: 12.5 },
  { level: 'local', graph: stationDiagram(shapes, exchanges), z: 14.5 },
])('$level diagram', ({ graph, z }) => {
  const aligned = alignStreets(graph, all, z < 14 ? alignStreets(stationDiagram(shapes, exchanges), all) : undefined)
  const scale = transitScale(z, 'auto')
  const factor = (2 ** z * 512) / 360
  const project = ([x, y]: Point) => ({ x: (x + 126.5) * factor, y: (55 - y) * factor * 1.68 })

  it('brings every scheduled service to one shared point per exchange', () => {
    const hubs = new Map<string, Set<string>>()
    expect(exchanges).toHaveLength(7)
    const lines = layoutLanes(
      aligned,
      project,
      scale.street,
      scale.spacing,
      all,
      5 * factor,
      3 * factor,
      (name, center) => {
        if (!hubs.has(name)) hubs.set(name, new Set())
        hubs.get(name)!.add(JSON.stringify(center))
      },
    )
    for (const place of exchanges) {
      expect(exchangeLetters[place.name]).toBeTruthy()
      const positions = hubs.get(place.name)!
      expect(positions.size, place.name).toBe(1)
      const arrivals = lines.filter(
        (l) => positions.has(JSON.stringify(l.points[0])) || positions.has(JSON.stringify(l.points.at(-1))),
      )
      expect(new Set(arrivals.map((l) => l.id)), place.name).toEqual(new Set(place.routes))
    }
    expect(exchanges.find((s) => s.name === 'Spruceland')?.routes).toHaveLength(10)
  })

  it('keeps all 17 routes connected after simplifying junctions', () => {
    for (const { id } of GUIDE) {
      const links = new Map<Point, Point[]>()
      for (const c of graph) {
        if (!c.routes.includes(id)) continue
        const a = c.points[0],
          b = c.points.at(-1)!
        links.set(a, [...(links.get(a) ?? []), b])
        links.set(b, [...(links.get(b) ?? []), a])
      }
      expect(links.size).toBeGreaterThan(0)
      const reached = new Set([links.keys().next().value!])
      for (const p of reached) for (const q of links.get(p)!) reached.add(q)
      expect(reached.size, 'Route ' + id).toBe(links.size)
    }
  })

  it('keeps Patricia Boulevard and the southern approach to Downtown on the same streets at both scales', () => {
    const victoria: Point = [-122.75495, 53.91049]
    const dominion: Point = [-122.74836, 53.91174]
    const at =
      (corner: Point) =>
      ([x, y]: Point) =>
        x === corner[0] && y === corner[1]
    const patricia = graph.filter((c) => c.points.some(at(dominion)))
    expect(patricia.find((c) => c.points.some(at(victoria)))?.routes).toEqual(['10', '15', '47', '161'])
    const south = patricia.find((c) => c.startExchange === 'Downtown' || c.endExchange === 'Downtown')
    expect(south?.routes).toEqual(['10', '15', '46', '47', '161'])
  })

  it('keeps 12 and 16 touching and in the same order around the College Heights bend', () => {
    const bend = aligned.find((c) => c.routes.join(',') === '12,16' && c.diagram.length > 4)!
    expect(bend).toBeDefined()
    const lanes = layoutLanes([bend], project, scale.street, scale.spacing, all, 5 * factor, 3 * factor)
    expect(lanes).toHaveLength(2)
    expect(scale.spacing).toBe(scale.width)
    const order = bend.lanes.map((lane) => lane.get('12')! - lane.get('16')!)
    expect(new Set(order).size).toBe(1)
    expect(Math.abs(order[0])).toBe(1)
  })
})

it('does not pull a nearby unrelated service into a transfer', () => {
  const place = { name: 'Test', routes: ['1'], latitude: 54, longitude: -123, stops: [] }
  const graph = stationDiagram(
    [
      {
        id: '1',
        coordinates: [
          [-123.01, 54],
          [-123, 54],
        ],
      },
      {
        id: '2',
        coordinates: [
          [-123, 53.99],
          [-123, 54.0001],
          [-123, 54.01],
        ],
      },
    ],
    [place],
  )
  const arrivals = graph.filter((c) => c.startExchange || c.endExchange)
  expect(arrivals.flatMap((c) => c.routes)).toEqual(['1'])
})

it('shows 7th and both sides of Dominion at Downtown while preserving the outer loop', () => {
  const city = stationDiagram(shapes, exchanges, 'city')
  const arms = city.filter((c) => c.startExchange === 'Downtown' || c.endExchange === 'Downtown')
  expect(arms.map((c) => c.routes.join('/')).sort()).toEqual(['10/15/46/47/161', '5/10/15/46/47/55', '5/47/55/161'])
  expect(city.some((c) => c.routes.join('/') === '46/47' && c.points[0] === c.points.at(-1))).toBe(true)
})

it('keeps 15 and 46 together on Victoria when the northern turns are grouped', () => {
  const local = alignStreets(stationDiagram(shapes, exchanges), all)
  const city = alignStreets(stationDiagram(shapes, exchanges, 'city'), all, local)
  const victoria = city.find((c) => c.routes.join('/') === '5/15/46/55/161')
  expect(victoria).toBeDefined()
  for (const lane of victoria!.lanes) expect(Math.abs(lane.get('15')! - lane.get('46')!)).toBe(1)
})

it('leaves a passing trip of a Downtown route outside the exchange', () => {
  const station = exchanges.find((e) => e.name === 'Downtown')!
  const a: Point = [station.longitude - 0.015, station.latitude + 0.004]
  const b: Point = [station.longitude, station.latitude + 0.004]
  const c: Point = [station.longitude + 0.01, station.latitude + 0.004]
  const city = stationDiagram([{ id: '5', coordinates: [a, b, c] }], [station], 'city')
  expect(city.every((c) => !c.startExchange && !c.endExchange)).toBe(true)
  expect(city.flatMap((c) => c.points)).toContain(b)
})
