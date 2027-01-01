import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  addCorner,
  alongGround,
  crossesDrawn,
  flatten,
  hallwayPiece,
  middleOf,
  moveCorner,
  moveRing,
  outlineProblem,
  placeCorner,
  plainOutline,
  rectangle,
  removeCorner,
  shapeAt,
  snapToWall,
  squareMetres,
  stepped,
  wallDirection,
  type Wall,
} from './areaDraw'
import type { XZ } from './areaShape'
import { openingAt } from './doorOpenings'
import { entranceCandidates } from './entrances'
import { facilityShapes, mainShapes } from './floorShapes'
import { readDetails } from './roomAreas'
import { floorOf, lineOf } from './routeGraph'
import { shippedRules } from './shippedRules'
import { campus, graph } from './visitorNetwork.testing'
import { readFacilityFloors } from './visitorFloors'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[B1-4]-.*\.bin$/.test(name),
})
const loaded = new Map<string, ReturnType<typeof mainShapes>>()
function shapes(floor: string) {
  let known = loaded.get(floor)
  if (!known) {
    const tile = tiles[Object.keys(tiles).find((path) => path.startsWith('assets/' + floor + '-'))!]
    const details = readDetails(
      read('floor-details-' + floor + '.bin'),
      createHash('sha256').update(tile).digest('hex'),
    )
    loaded.set(floor, (known = mainShapes({ ...decodeOpenIndoorDrawing(gunzipSync(tile)), details })))
  }
  return known
}
const degrees = (radians: number) => ((((radians * 180) / Math.PI) % 90) + 90) % 90
const width = ([a, b]: readonly [XZ, XZ]) => Math.hypot(b[0] - a[0], b[1] - a[1])
const square: XZ[] = [
  [0, 0],
  [4, 0],
  [4, 3],
  [0, 3],
]

describe('drawing against walls', () => {
  it('puts points along a line for ground that is not flat', () => {
    expect(
      alongGround(
        [
          [0, 0],
          [5, 0],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [5 / 3, 0],
      [10 / 3, 0],
      [5, 0],
    ])
    expect(
      alongGround(
        [
          [0, 0],
          [2, 0],
          [2, 1],
        ],
        2,
        true,
      ),
    ).toHaveLength(4)
  })
  const turned = (16 * Math.PI) / 180
  const wall: Wall = [
    [0, 0],
    [10 * Math.cos(turned), 10 * Math.sin(turned)],
  ]
  it('takes the direction of the nearest wall, not of a post beside it', () => {
    const post: Wall = [
      [5, 3],
      [5.2, 3],
    ]
    expect(degrees(wallDirection([post, wall], [5, 3.1])!)).toBeCloseTo(16, 6)
    expect(wallDirection([wall], [500, 500])).toBeUndefined()
    // A drag from beside one wall that ends along another goes by the one that is near all of it.
    const long: Wall = [
      [0, 10],
      [30, 10],
    ]
    const short: Wall = [
      [0, 4],
      [1, 3],
    ]
    expect(degrees(wallDirection([short, long], [1, 6], 25)!)).toBeCloseTo(45, 6)
    expect(degrees(wallDirection([short, long], [1, 6], 25, [20, 9])!)).toBeCloseTo(0, 6)
  })
  it('makes a rectangle square to that wall', () => {
    const ring = rectangle([1, 1], [5, 6], turned)
    expect([ring[0], ring[2]]).toEqual([
      [1, 1],
      [5, 6],
    ])
    ring.forEach((b, i) => {
      const [a, c] = [ring[(i + 3) % 4], ring[(i + 1) % 4]]
      expect((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])).toBeCloseTo(0, 9)
      expect(degrees(Math.atan2(c[1] - b[1], c[0] - b[0]))).toBeCloseTo(16, 6)
    })
    // From any pair of corners, whichever way the wall happens to run.
    expect(squareMetres(rectangle([1, 1], [5, 6], turned + Math.PI / 2))).toBeCloseTo(squareMetres(ring), 9)
  })
  it('keeps 45 degree steps from the wall', () => {
    const [x, z] = stepped([0, 0], [10, 3.5], turned)
    expect(degrees(Math.atan2(z, x))).toBeCloseTo(16, 6)
    expect(
      degrees(Math.atan2(...(stepped([0, 0], [1, 9], turned).reverse() as [number, number])) - turned) % 45,
    ).toBeCloseTo(0, 6)
  })
  it('puts a corner straight on from the last one, on a wall, or where it was put', () => {
    const last: XZ = [1, 3]
    const straight = placeCorner([9, 4.9], { walls: [wall], reach: 0.5, last, straight: true })
    expect(degrees(Math.atan2(straight.at[1] - 3, straight.at[0] - 1))).toBeCloseTo(16, 6)
    expect(placeCorner([0.1, 0.1], { walls: [wall], reach: 0.5, last })).toEqual({ at: [0, 0], to: 'corner' })
    expect(placeCorner([0.1, 0.1], { walls: [wall], reach: 0 })).toEqual({ at: [0.1, 0.1] })
  })
  it('goes to a corner before the side of a wall, and to neither from too far', () => {
    expect(snapToWall([wall], [0.2, 0.1], 0.5)).toEqual({ at: [0, 0], to: 'corner' })
    expect(snapToWall([wall], [5, 1.6], 0.5)?.to).toBe('wall')
    expect(snapToWall([wall], [5, 3], 0.5)).toBeUndefined()
  })
})

describe('an outline', () => {
  it('is moved, bent and made plain again', () => {
    expect(moveRing(square, [1, -1])[2]).toEqual([5, 2])
    expect(moveCorner(square, 0, [-1, -1])[0]).toEqual([-1, -1])
    const more = addCorner(square, 3, middleOf(square, 3))
    expect(more).toHaveLength(5)
    expect(more[4]).toEqual([0, 1.5])
    expect(removeCorner(more, 4)).toEqual(square)
    expect(plainOutline(more)).toEqual(square)
    expect(removeCorner(square.slice(1), 0)).toHaveLength(3)
  })
  it('is refused in words when its sides cross', () => {
    expect(outlineProblem(square)).toBeUndefined()
    expect(outlineProblem([square[0], square[2], square[1], square[3]])).toMatch(/sides cross/)
    expect(outlineProblem(square.slice(2))).toMatch(/three corners/)
    expect(outlineProblem(square.map(([x, z]): XZ => [x / 100, z / 100]))).toMatch(/too small/)
    expect(crossesDrawn(square.slice(0, 3), [2, -2])).toBe(true)
    expect(crossesDrawn(square.slice(0, 3), [0, 3])).toBe(false)
  })
  it('comes back from metres to the same place outdoors', () => {
    const { to, from } = flatten([-122.81, 53.89])
    const [lng, lat] = from(to([-122.8123, 53.8911]))
    expect(lng).toBeCloseTo(-122.8123, 9)
    expect(lat).toBeCloseTo(53.8911, 9)
    expect(Math.hypot(...to([-122.81, 53.8909]))).toBeCloseTo(100.2, 0)
  })
})

describe('the floors as they are drawn', () => {
  it('have walls turned from the drawing’s own axes, which an area follows', () => {
    const { walls, openings } = shapes('4')
    const at: XZ = [57.35, 129.54]
    expect(degrees(wallDirection(walls, at)!)).toBeGreaterThan(70)
    expect(degrees(wallDirection(walls, at)!)).toBeLessThan(77)
    const ring = hallwayPiece([...walls, ...openings], [55.4, 127.6], 3)!
    expect(outlineProblem(ring)).toBeUndefined()
    expect(Math.min(width([ring[0], ring[1]]), width([ring[1], ring[2]]))).toBeGreaterThan(1.2)
    expect(Math.max(width([ring[0], ring[1]]), width([ring[1], ring[2]]))).toBeLessThan(8)
  })
  it('have a doorway at the door by 03-3030, across the way through it', () => {
    const [link] = shippedRules.links
    const middle: XZ = [(link.from[0] + link.to[0]) / 2, (link.from[1] + link.to[1]) / 2]
    const door = openingAt(shapes('4').openings, middle)!
    expect(width(door)).toBeGreaterThan(0.7)
    expect(width(door)).toBeLessThan(1.2)
    const across = Math.atan2(door[1][1] - door[0][1], door[1][0] - door[0][0])
    const through = Math.atan2(link.to[1] - link.from[1], link.to[0] - link.from[0])
    expect(Math.abs(Math.cos(across - through))).toBeLessThan(0.1)
  })
  it('have one at nearly every door of the walking network and every entrance', () => {
    const seen = new Set<unknown>()
    let [found, all] = [0, 0]
    for (const edge of graph.e) {
      if (typeof edge.door !== 'number' || seen.has(edge.door)) continue
      seen.add(edge.door)
      all++
      const line = lineOf(graph, edge)
      const [a, b] = [line[0], line.at(-1)!]
      if (openingAt(shapes(floorOf(graph, edge.a)).openings, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) found++
    }
    expect(all).toBeGreaterThan(150)
    expect(found / all).toBeGreaterThan(0.93)
    const missing = entranceCandidates(campus.network).filter(({ floor, via, sill }) => {
      const [x, z] = via![sill! - 1]
      return !openingAt(shapes(floor).openings, [x, z], 0.3)
    })
    // The drawings leave out the outer doors of three.
    expect(missing.map((e) => e.room)).toEqual(['04-238', '05-200', '07-276'])
  })
  it('have rooms with an outline of their own', () => {
    const { rooms } = shapes('2')
    const room = rooms.find((r) => r.id === '04-201') ?? rooms[0]
    expect(outlineProblem(room.ring)).toBeUndefined()
    for (const floor of ['B', '1', '2', '3', '4'])
      expect(shapes(floor).rooms.filter((r) => squareMetres(r.ring) > 1 && outlineProblem(r.ring))).toEqual([])
    expect(shapeAt([{ ring: square }, { ring: square.map(([x, z]): XZ => [x * 2, z * 2]) }], [1, 1])!.ring).toBe(square)
  })
  it('include the Sport Centre and the labs', () => {
    const packet = readFacilityFloors(JSON.parse(read('facility-cells.json').toString()))
    for (const floor of packet.buildings.flatMap((b) => b.floors)) {
      const { walls, openings } = facilityShapes(floor)
      expect(walls.length).toBeGreaterThan(20)
      expect(openings.length).toBeGreaterThan(3)
    }
  })
})
