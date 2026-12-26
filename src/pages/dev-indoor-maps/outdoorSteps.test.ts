import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { Point } from '@/lib/mapSheet/drawOps'
import { stepsAt } from './campusPaths'
import { mapToSite, readCampusSite } from './campusSite'
import { ramps, stairs } from './outdoorPieces'
import { createWalking } from './walking'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const site = readCampusSite(read('./campus-site.json'))
type Part = Point[][]
type Drawn = { properties: { kind: string }; geometry: { type: string; coordinates: Part | Part[] } }
const paved = ['walk', 'plaza', 'road', 'parking', 'gravel', 'crossing']
/** All that a flight may start and end on: the pavement and the buildings, in metres. */
const firm: Part[] = [
  ...(read('./campus-roads.json').features as Drawn[])
    .filter(({ properties }) => paved.includes(properties.kind))
    .flatMap(({ geometry: { type, coordinates } }) => (type === 'Polygon' ? [coordinates] : coordinates) as Part[])
    .map((part) => part.map((ring) => ring.map((p) => mapToSite(site, p)))),
  ...site.buildings.flatMap(({ parts }) => parts as Part[]),
]

const inRing = ([x, y]: Point, ring: Point[]) =>
  ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]
    return ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay) ? !odd : odd
  }, false)
const toEdge = ([x, y]: Point, ring: Point[]) =>
  Math.min(
    ...ring.map(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]
      const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)
      const t = Math.max(0, Math.min(1, along))
      return Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y)
    }),
  )
const gap = (p: Point) =>
  Math.min(
    ...firm.map(([outline, ...holes]) =>
      inRing(p, outline) && !holes.some((hole) => inRing(p, hole))
        ? 0
        : Math.min(...[outline, ...holes].map((ring) => toEdge(p, ring))),
    ),
  )

/** Ends that stand on something else. */
const elsewhere = new Map([['cabin head', "the deck of the garden's way in, which is a shelter and not pavement"]])

/** Places across a flight, so many metres past its foot (`end` 0) or its head (1), on its middle and near its sides. */
function across({ foot, head, width }: (typeof stairs | typeof ramps)[number], share: number, past = 0) {
  const [[ax, ay], [bx, by]] = [mapToSite(site, foot), mapToSite(site, head)]
  const run = Math.hypot(bx - ax, by - ay)
  const [c, s] = [(bx - ax) / run, (by - ay) / run]
  const along = run * share + past
  return [0, 0.35, -0.35].map((side): Point => [ax + c * along - s * side * width, ay + s * along + c * side * width])
}

it('joins each flight of outdoor steps and each ramp to pavement or a building at both ends', () => {
  const loose = [...stairs, ...ramps].flatMap((flight) =>
    (['foot', 'head'] as const).flatMap((end) => {
      const off = Math.max(...across(flight, end === 'foot' ? 0 : 1, end === 'foot' ? -0.3 : 0.3).map(gap))
      return off > 0.1 ? [`${flight.id} ${end}`] : []
    }),
  )
  expect(loose).toEqual([...elsewhere.keys()])
})

it('lays each flight and ramp in its walk, with no grass beside it', () => {
  const out = [...stairs, ...ramps].flatMap((flight) =>
    [0, 0.25, 0.5, 0.75, 1].some((share) => across(flight, share).some((p) => gap(p) > 0.1)) ? [flight.id] : [],
  )
  expect(out).toEqual([])
})

it('warns of steps on every path that runs through a flight', () => {
  const { walks, point } = createWalking(read('./trails.json'), read('./campus-paths.json'))
  const silent = stairs.flatMap((flight) => {
    const [middle] = across(flight, 0.5)
    const [foot, head] = [mapToSite(site, flight.foot), mapToSite(site, flight.head)]
    return walks.edges
      .filter(({ from, to }) => {
        const [a, b] = [point(from), point(to)].map((p) => mapToSite(site, p as Point))
        const [dx, dy, sx, sy] = [b[0] - a[0], b[1] - a[1], head[0] - foot[0], head[1] - foot[1]]
        const along = Math.abs(dx * sx + dy * sy) / (Math.hypot(dx, dy) * Math.hypot(sx, sy))
        return along > 0.5 && toEdge(middle, [a, b]) < flight.width / 2
      })
      .filter(({ id, sourceRoute }) => !stepsAt(sourceRoute ?? '', [id]).length)
      .map(({ id }) => `${flight.id} ${id}`)
  })
  expect(silent).toEqual([])
})
