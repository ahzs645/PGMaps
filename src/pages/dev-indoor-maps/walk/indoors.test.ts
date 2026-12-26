import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import * as materials from '../buildingMaterials'
import type { Floor } from '../campus'
import ground from '../campus-ground.json'
import { closedDoors, closedFaces } from '../closedBuildings'
import { mainOpenings } from '../doorOpenings'
import { floorOf, lineOf } from '../routeGraph'
import { readDetails } from '../roomAreas'
import { graph } from '../visitorNetwork.testing'
import { createWalking } from '../walking'
import { footing } from './footing'
import { indoorParts, indoorWays, type FloorDrawing } from './indoors'
import { mainFrame } from './outdoors'
import { solids } from './solid'
import { buffersOf } from './world'

const read = (name: string) => readFileSync(new URL('../' + name, import.meta.url))
const json = (name: string) => JSON.parse(read(name).toString())
const network = createWalking(json('trails.json'), json('campus-paths.json'), json('approaches.json'))
const tiles = unzipSync(new Uint8Array(read('../../../scripts/indoor-maps/visitor.zip')), {
  filter: ({ name }) => /^assets\/[1-4B]-.*\.bin$/.test(name),
})
function load(floor: Floor): FloorDrawing {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith(`assets/${floor}-`))!]
  const digest = createHash('sha256').update(tile).digest('hex')
  const details = readDetails(new Uint8Array(read(`floor-details-${floor}.bin`)), digest)
  return { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details }
}
const first = load('1')
const drawings = { B: load('B'), '1': first, '2': load('2'), '3': load('3'), '4': load('4') }
const parts = indoorParts({
  floor: '1',
  drawings,
  closed: closedFaces(closedDoors(network), materials),
})
const stand = footing(solids(parts))
const spot = (x: number, z: number) => {
  const [east, south] = mainFrame.put(x, z, 0)
  return [east / mainFrame.metre, south / mainFrame.metre] as const
}
/** The heights over Floor 1 where an upright line through a place meets the level faces of a part. */
function levels(id: string, x: number, z: number) {
  const { positions: p } = parts.find((part) => part.id === id)!
  const found: number[] = []
  for (let i = 0; i < p.length; i += 9) {
    const [ax, az, bx, bz, cx, cz] = [p[i], p[i + 2], p[i + 3], p[i + 5], p[i + 6], p[i + 8]]
    const size = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
    const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / size
    const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / size
    if (u >= 0 && v >= 0 && u + v <= 1)
      found.push(p[i + 1] + u * (p[i + 4] - p[i + 1]) + v * (p[i + 7] - p[i + 1]) - ground.floor1)
  }
  return found
}

describe('a floor for someone who stands on it', () => {
  it('can be handed over by the worker, which then makes the next one', () => {
    const shared = new Set(parts.flatMap(({ surface }) => (surface ? [surface.table.buffer] : [])))
    expect(shared.size).toBeGreaterThan(0)
    expect(buffersOf(solids(parts)).filter((buffer) => shared.has(buffer))).toEqual([])
  })
  it('is made of whole triangles', () => {
    let triangles = 0
    for (const { positions, colours, surface } of parts) {
      expect(positions.length % 9).toBe(0)
      expect(colours.length).toBe(positions.length)
      expect(surface!.values.length).toBe(positions.length)
      expect(positions.every(Number.isFinite) && colours.every(Number.isFinite)).toBe(true)
      triangles += positions.length / 9
    }
    expect(triangles).toBeGreaterThan(200_000)
    expect(triangles).toBeLessThan(500_000)
  })

  it('has a ceiling under Floor 2, with walls up to it', () => {
    // A corridor in Building 08, whose floor is a metre up.
    const [x, z] = spot(-6, -106)
    expect(Math.min(...levels('ceiling', x, z))).toBeCloseTo(4.1, 1)
    const { positions: p } = parts.find(({ id }) => id === 'walls')!
    const tops: number[] = []
    for (let i = 0; i < p.length; i += 9)
      if (Math.hypot(p[i] - x, p[i + 2] - z) < 8) tops.push(Math.max(p[i + 1], p[i + 4], p[i + 7]) - ground.floor1)
    // Past the ceiling by a little, so that no light comes through.
    expect(tops.filter((top) => Math.abs(top - 4.12) < 0.02).length).toBeGreaterThan(20)
  })

  it('has no ceiling over the open hall of Building 10 before its roof', () => {
    const [x, z] = spot(9, -160)
    expect(levels('ceiling', x, z).every((height) => height > 12)).toBe(true)
  })

  it('leaves the doorways open', () => {
    let [doors, through] = [0, 0]
    for (const [a, b] of mainOpenings(first)) {
      const run = Math.hypot(b[0] - a[0], b[1] - a[1])
      const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const [u, w] = [(a[1] - b[1]) / run, (b[0] - a[0]) / run]
      const [from, to] = [spot(x - 0.4 * u, z - 0.4 * w), spot(x + 0.4 * u, z + 0.4 * w)]
      const [here, there] = [from, to].map((at) => stand.under(...at, ground.floor1 + 1.1, 0, 2.6))
      // An ordinary door with floor on both sides, not one to the outside.
      if (run > 1.3 || here === undefined || there === undefined) continue
      const end = stand.walk([from[0], here, from[1]], to[0] - from[0], to[1] - from[1])
      doors++
      if (Math.hypot(end[0] - to[0], end[2] - to[1]) < 0.3) through++
    }
    expect(doors).toBeGreaterThan(300)
    expect(through / doors).toBeGreaterThan(0.95)
  })

  it('lets people walk where directions go', () => {
    const lines = graph.e.filter(
      ({ a, b, change }) => change === undefined && floorOf(graph, a) === '1' && floorOf(graph, b) === '1',
    )
    const walked = lines.filter((edge) => {
      const [start, ...rest] = lineOf(graph, edge).map(([x, z]) => spot(x, z))
      const height = ground.floor1 + graph.levels[graph.v[edge.a][2]][1] * 0.3048
      const y = stand.under(...start, height)
      if (y === undefined) return false
      let at: [number, number, number] = [start[0], y, start[1]]
      return rest.every(([x, z]) => {
        at = stand.walk(at, x - at[0], z - at[2])
        return Math.hypot(at[0] - x, at[2] - z) < 0.6
      })
    })
    expect(walked.length / lines.length).toBeGreaterThan(0.98)
  })
})

describe('a hall with a measured roof', () => {
  it('has no plaster under its boards', () => {
    for (const [x, z] of [
      [7, 10],
      [9, 8],
    ])
      expect(levels('ceiling', ...spot(x, z)).filter((height) => height > 3 && height < 7)).toEqual([])
  })
})

describe('the ways off a floor', () => {
  const floors: Floor[] = ['B', '1', '2', '3', '4']
  it('have both ends', () => {
    for (const floor of floors) {
      const ways = indoorWays(network, floor, graph, drawings)
      expect(ways.length).toBeGreaterThan(0)
      for (const { at, y, to, label } of ways) {
        expect([...at, y, ...to.at, to.y].every(Number.isFinite)).toBe(true)
        expect(to.floor).not.toBe(floor)
        expect(label).not.toBe('')
      }
    }
  }, 60_000)
  it('go outside, and up and down', () => {
    const ways = indoorWays(network, '1', graph)
    const doors = ways.filter(({ kind }) => kind === 'door')
    expect(doors.length).toBeGreaterThan(10)
    for (const { at, to } of doors) {
      expect(to.floor).toBe('outdoors')
      expect(Math.hypot(at[0] - to.at[0], at[1] - to.at[1])).toBeCloseTo(2, 1)
    }
    const labels = ways.map(({ label }) => label)
    expect(labels).toContain('Take the lift up to Floor 3')
    expect(labels).toContain('Go up to Floor 2')
    expect(labels).toContain('Go down to the basement')
    // Every way to another floor has one back.
    for (const { kind, at, to } of ways) {
      if (to.floor === 'outdoors') continue
      const back = indoorWays(network, to.floor, graph).filter((way) => way.kind === kind && way.to.floor === '1')
      expect(back.some((way) => Math.hypot(way.to.at[0] - at[0], way.to.at[1] - at[1]) < 0.01)).toBe(true)
    }
  })
  it('take in the stairs that only the drawings have', () => {
    const count = (floor: Floor, to: Floor) =>
      indoorWays(network, floor, graph, drawings).filter((way) => way.kind === 'stairs' && way.to.floor === to).length
    for (const [lower, upper, least] of [
      ['B', '1', 5],
      ['1', '2', 17],
      ['2', '3', 17],
      ['3', '4', 13],
    ] as const) {
      expect(count(lower, upper)).toBeGreaterThanOrEqual(least)
      expect(count(upper, lower)).toBe(count(lower, upper))
    }
  })
  it('have a floor at both ends', () => {
    const feet = new Map(
      floors.map((floor) => [floor, footing(solids(floor === '1' ? parts : indoorParts({ floor, drawings })))]),
    )
    for (const floor of floors)
      for (const { at, y, to } of indoorWays(network, floor, graph, drawings)) {
        expect(feet.get(floor)!.under(...at, y, 0.2, 0.2)).toBeDefined()
        if (to.floor !== 'outdoors') expect(feet.get(to.floor)!.under(...to.at, to.y, 0.2, 0.2)).toBeDefined()
      }
  }, 60_000)
})
