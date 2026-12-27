import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Point } from '@/lib/mapSheet/drawOps'
import { mapToSite, readCampusSite } from './campusSite'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const site = readCampusSite(read('./campus-site.json'))
interface Shape {
  id: string
  kind: string
  source: string
  /** Each part's outline before its holes, in metres. */
  parts: Point[][][]
}
const shapes: Shape[] = read('./campus-roads.json').features.map(
  (f: {
    id: string
    properties: { kind: string; source: string }
    geometry: { type: string; coordinates: unknown }
  }) => ({
    id: f.id,
    kind: f.properties.kind,
    source: f.properties.source,
    parts: ((f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as Point[][][]).map(
      (part) => part.map((ring) => ring.map((p) => mapToSite(site, p))),
    ),
  }),
)
const inRing = ([x, y]: Point, ring: Point[]) =>
  ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]
    return ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay) ? !odd : odd
  }, false)
const on = (p: Point, parts: Point[][][]) =>
  parts.some(([outline, ...holes]) => inRing(p, outline) && !holes.some((hole) => inRing(p, hole)))
const toEdge = ([x, y]: Point, ring: Point[]) =>
  Math.min(
    ...ring.map(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]
      const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)
      const t = Math.max(0, Math.min(1, along))
      return Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y)
    }),
  )
const of = (...kinds: string[]) => shapes.filter(({ kind }) => kinds.includes(kind))
const find = (id: string) => shapes.find((s) => s.id === id)!

describe('the ground of campus', () => {
  it('has closed rings, known kinds, a source, and each id once', () => {
    const known = ['grass', 'woods', 'garden', 'bed', 'water', 'track', 'gravel', 'road', 'parking', 'walk', 'plaza']
    expect(new Set(shapes.map(({ kind }) => kind))).toEqual(new Set([...known, 'plot', 'crossing']))
    expect(new Set(shapes.map(({ id }) => id)).size).toBe(shapes.length)
    for (const { id, source, parts } of shapes) {
      expect(source, id).toBeTruthy()
      for (const ring of parts.flat()) {
        expect(ring.length, id).toBeGreaterThan(3)
        expect(ring[0], id).toEqual(ring.at(-1))
      }
    }
  })

  it('keeps walks and plazas off the buildings', () => {
    const buildings = site.buildings.flatMap(({ parts }) => parts)
    // These go under a canopy, which the drawing has as part of the building.
    const covered = ['library-walk', 'health-plaza', 'sport-plaza']
    // The drawing's outline is larger than the building here: photographs show open pavement inside it.
    const open = [
      'conference-ramp',
      'lab-court',
      'lab-east-walk',
      'lab-lot-walk',
      'teaching-lab-east-walk',
      'teaching-north',
    ]
    const walked = of('walk', 'plaza', 'gravel').filter(({ id }) => ![...covered, ...open].includes(id))
    const deep = walked.flatMap(({ id, parts }) =>
      parts
        .flat(2)
        .filter((p) => buildings.some((part) => on(p, [part]) && Math.min(...part.map((r) => toEdge(p, r))) > 0.7))
        .map((p) => `${id} ${p.map((v) => v.toFixed(1)).join(' ')}`),
    )
    expect(deep).toEqual([])
  })

  it('has grass under every walk, road and lot on campus', () => {
    const ground = find('campus-ground').parts
    for (const { id, parts } of of('walk', 'plaza', 'parking', 'road'))
      for (const p of parts.flat(2)) expect(on(p, ground), `${id} ${p}`).toBe(true)
  })

  it('has asphalt under the parking stalls', () => {
    const asphalt = of('parking', 'road').flatMap(({ parts }) => parts)
    for (const { name, lines } of site.lots) {
      const off = lines.filter(([[ax, ay], [bx, by]]) => !on([(ax + bx) / 2, (ay + by) / 2], asphalt))
      // A few lines run along a kerb or the edge of an island.
      expect(off.length, name).toBeLessThan(Math.max(4, lines.length * 0.1))
    }
  })
})
