import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { layoutLanes, transitScale, type Point, type RouteInput } from '../lib/transitiveBundling'
import { GUIDE, readRoutes } from './network'
import { streetNetwork } from './streetNetwork'

const point = (x: number, y: number): Point => [x / 65400, y / 111320]
const shapes = readRoutes(JSON.parse(readFileSync('public/data/transit/prince_george_gtfs_routes.geojson', 'utf8')))
const hidden = new Set<string>()
const network = streetNetwork(shapes, hidden)

describe('street detail', () => {
  it('shares a sparse and a dense trip through a branch but keeps a true detour', () => {
    const a = point(0, 0),
      b = point(120, 10),
      c = point(240, 0)
    const input: RouteInput[] = [
      { id: '5', coordinates: [a, c] },
      { id: '55', coordinates: [c, b, a] },
      { id: '1', coordinates: [b, point(120, 140)] },
      { id: '11', coordinates: [a, point(120, -70), c] },
    ]
    const graph = streetNetwork(input, new Set(['55']))(18)
    const shared = graph.filter((edge) => edge.routes.includes('5'))
    expect(shared).toHaveLength(2)
    for (const edge of shared) {
      expect(edge.routes).toEqual(['5', '55'])
      expect([...edge.lanes![0]]).toEqual([['5', 0]])
    }
    expect(graph.filter((edge) => edge.routes.includes('11'))).toHaveLength(1)
    expect(input[0].coordinates).toEqual([a, c])
  })

  it('reuses each resolution and reveals opposing carriageways when they fit', () => {
    const detail = streetNetwork(
      [
        { id: '5', coordinates: [point(0, 0), point(300, 0)] },
        { id: '55', coordinates: [point(300, 17), point(0, 17)] },
      ],
      hidden,
    )
    expect(detail(14.5)).toHaveLength(1)
    expect(detail(17.25)).toHaveLength(2)
    expect(detail(15)).toBe(detail(14.5))
    expect(detail(18)).toBe(detail(17.25))
  })

  it.each([14.5, 16, 18])('keeps every service connected at zoom %s', (zoom) => {
    for (const { id } of GUIDE) {
      const nodes = new Map<Point, Point[]>()
      for (const edge of network(zoom)) {
        if (!edge.routes.includes(id)) continue
        const a = edge.points[0],
          b = edge.points.at(-1)!
        nodes.set(a, [...(nodes.get(a) ?? []), b])
        nodes.set(b, [...(nodes.get(b) ?? []), a])
      }
      expect(nodes.size).toBeGreaterThan(0)
      const reached = new Set([nodes.keys().next().value!])
      for (const p of reached) for (const q of nodes.get(p)!) reached.add(q)
      expect(reached.size, 'Route ' + id).toBe(nodes.size)
    }
  })

  it.each([
    {
      name: 'John Hart Highway',
      zoom: 14.5,
      lon: -122.765443,
      lat: 53.955601,
      eastWest: false,
      routes: ['88', '89', '97'],
    },
    { name: 'College Heights', zoom: 15, lon: -122.779393, lat: 53.871578, eastWest: false, routes: ['12', '161'] },
    {
      name: 'Nechako crossing',
      zoom: 16,
      lon: -122.780623,
      lat: 53.927015,
      eastWest: false,
      routes: ['88', '89', '91', '96', '97'],
    },
    {
      name: '5th Avenue',
      zoom: 17.25,
      lon: -122.789029,
      lat: 53.920583,
      eastWest: true,
      routes: ['1', '5', '11', '55'],
    },
  ])('keeps each colour visible through the $name fork at zoom $zoom', ({ zoom, lon, lat, eastWest, routes }) => {
    const px = (2 ** zoom * 512) / 360
    const project = ([x, y]: Point) => ({
      x: 500 + (x - lon) * px,
      y: 500 + ((lat - y) * px) / Math.cos((lat * Math.PI) / 180),
    })
    const { spacing } = transitScale(zoom, 'auto')
    const lanes = layoutLanes(network(zoom), project, 1, spacing, hidden, 1000, 1000)
    // Intersect the actual rendered lanes with a cross-section of the road.
    const along = eastWest ? 'x' : 'y',
      across = eastWest ? 'y' : 'x'
    const offsets: number[] = []
    const visible = new Set<string>()
    for (const { id, points } of lanes) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i]
        const t = (500 - a[along]) / (b[along] - a[along])
        if (!(t >= 0 && t < 1)) continue
        const offset = (a[across] + t * (b[across] - a[across]) - 500) / spacing
        if (Math.abs(offset) > 7) continue
        offsets.push(offset)
        visible.add(id)
      }
    }
    expect(visible).toEqual(new Set(routes))
    offsets.sort((a, b) => a - b)
    for (let i = 1; i < offsets.length; i++) expect(offsets[i] - offsets[i - 1]).toBeGreaterThan(0.86)
  })
})
