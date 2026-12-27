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
import { fromHall } from '../hallFrames'
import { halls } from '../indoorMaterials'
import { venueOf, type Storey } from '../mapFloors'
import { floorOf, lineOf } from '../routeGraph'
import { readDetails } from '../roomAreas'
import { readFacilityFloors } from '../visitorFloors'
import { stepFronts } from '../stepFronts'
import { graph } from '../visitorNetwork.testing'
import { createWalking } from '../walking'
import type { DrawingFloor } from '../interiorDrawing'
import { footing } from './footing'
import { indoorParts, indoorWays, outdoorsDrop, type Drawings } from './indoors'
import { mainFrame } from './outdoors'
import { solids } from './solid'
import { slabOf, zeroOf } from './storeys'
import { campusSpot } from './venueFrames'
import { buffersOf } from './world'

const read = (name: string) => readFileSync(new URL('../' + name, import.meta.url))
const json = (name: string) => JSON.parse(read(name).toString())
const network = createWalking(json('trails.json'), json('campus-paths.json'), json('approaches.json'))
const tiles = unzipSync(new Uint8Array(read('../../../scripts/indoor-maps/visitor.zip')), {
  filter: ({ name }) => /^assets\/[1-4B]-.*\.bin$/.test(name),
})
function load(floor: Floor) {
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

describe('the Rotunda', () => {
  const ramp = halls.find(({ id }) => id === 'ramp-04-123')!
  const place = (t: number, u: number) => spot(...fromHall(ramp, t, u))
  it('has a ramp to walk up and down, from side to side', () => {
    for (const lane of [-2, -1, 0, 0.5]) {
      const [[east, south], [far, out]] = [place(0.4, lane), place(9, lane)]
      const top = stand.under(east, south, ground.floor1 + 1.2, 0.2, 0.6)!
      const down = stand.walk([east, top, south], far - east, out - south)
      expect(Math.hypot(down[0] - far, down[2] - out)).toBeLessThan(0.6)
      expect(top - down[1]).toBeGreaterThan(0.8)
      const up = stand.walk(down, east - down[0], south - down[2])
      expect(up[1]).toBeCloseTo(top, 1)
    }
  })
})

describe('a theatre', () => {
  it('has fronts under its steps', () => {
    for (const floor of ['1', '2', '3'] as const) {
      const { positions: p } = drawings[floor]
      const { corners, unseen } = stepFronts(drawings[floor])
      const moved = [...corners].map(([corner, [x, y, z]]) => ({
        down: p[corner + 1] - y,
        back: Math.hypot(x - p[corner], z - p[corner + 2]),
      }))
      const fronts = moved.filter(({ down }) => down > 0.1)
      expect(fronts.length).toBeGreaterThan(100)
      expect(Math.max(...moved.map(({ down }) => down))).toBeLessThan(1)
      expect(Math.min(...moved.map(({ down }) => down))).toBeGreaterThan(-0.001)
      // The fronts stand a little behind their edges, and the backs run on under the next step.
      const far = fronts.filter((front) => front.back > 0.05).length / fronts.length
      expect(far).toBeGreaterThan(0.1)
      expect(far).toBeLessThan(0.7)
      expect(unseen.length).toBeGreaterThan(50)
    }
  })
})

describe('the Northern Sport Centre and the Forestry Laboratory', () => {
  const levelsOf = readFacilityFloors(json('facility-cells.json')).buildings.flatMap(({ floors }) => floors)
  const plans = Object.fromEntries(levelsOf.map((level) => [level.id, level])) as Drawings
  const names = Object.keys(plans) as Storey[]
  const built = new Map(
    names.map((floor) => {
      const closed = closedFaces(closedDoors(network), materials, venueOf(floor))
      return [floor, indoorParts({ floor, drawings: plans, closed })] as const
    }),
  )
  const feet = new Map(names.map((floor) => [floor, footing(solids(built.get(floor)!))]))
  const base = (floor: Storey) => zeroOf(floor) + slabOf(floor)
  /** The lowest thing overhead. */
  const over = (floor: Storey, x: number, z: number) => {
    const [east, south] = campusSpot(venueOf(floor), [x, z])
    let least = Infinity
    for (const { positions: p } of built.get(floor)!)
      for (let i = 0; i < p.length; i += 9) {
        const [ax, az, bx, bz, cx, cz] = [p[i], p[i + 2], p[i + 3], p[i + 5], p[i + 6], p[i + 8]]
        const size = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
        const u = ((east - ax) * (cz - az) - (cx - ax) * (south - az)) / size
        const v = ((bx - ax) * (south - az) - (east - ax) * (bz - az)) / size
        const y = p[i + 1] + u * (p[i + 4] - p[i + 1]) + v * (p[i + 7] - p[i + 1]) - base(floor)
        if (u >= 0 && v >= 0 && u + v <= 1 && y > 1) least = Math.min(least, y)
      }
    return least
  }
  it('have five levels of whole triangles, which the outdoors need not go down for', () => {
    expect([...names].sort()).toEqual(['11-1', '11-2', '14-1', '14-2', '14-3'])
    for (const [floor, parts] of built) {
      expect(parts.map(({ id }) => id)).toEqual(expect.arrayContaining(['floor', 'walls', 'ceiling', 'outside']))
      for (const { positions } of parts)
        expect(positions.length % 9 === 0 && positions.every(Number.isFinite)).toBe(true)
      expect(outdoorsDrop(floor)).toBe(0)
    }
  })
  it('have a floor in their doorways', () => {
    for (const floor of names) {
      const { doors } = plans[floor] as DrawingFloor
      const without: string[] = []
      for (let i = 0; i < doors.length; i += 18) {
        const middle = [(doors[i] + doors[i + 3]) / 2, (doors[i + 2] + doors[i + 5]) / 2] as const
        const at = campusSpot(venueOf(floor), middle)
        if (feet.get(floor)!.under(...at, base(floor), 0.3, 0.3) === undefined) without.push(middle.join())
      }
      expect(without, floor).toEqual([])
    }
  })
  it('have a ceiling over rooms, and only a roof over the halls', () => {
    // A lab, an office on Level 2, a change room, a physiotherapy room.
    for (const [floor, x, z] of [
      ['11-1', 0, 5],
      ['11-2', 3, -8.5],
      ['14-1', 5, 10],
      ['14-2', 27, 60],
    ] as const) {
      expect(over(floor, x, z)).toBeGreaterThan(2.7)
      expect(over(floor, x, z)).toBeLessThan(4.2)
    }
    // The field house, the gymnasium, and the running track.
    expect(over('14-1', -38, 0)).toBeGreaterThan(12)
    expect(over('14-1', 27, 0)).toBeGreaterThan(12)
    expect(over('14-3', -40, 30)).toBeGreaterThan(4)
  })
  it('have ways to every level and to the outside, with a floor at both ends and a way back', () => {
    const ways = new Map(names.map((floor) => [floor, indoorWays(network, floor, undefined, plans)]))
    const list = (floor: Storey) => ways.get(floor)!.map(({ kind, to }) => kind + ' ' + to.floor)
    expect([...new Set(list('11-1'))].sort()).toEqual(['door outdoors', 'stairs 11-2'])
    expect(list('11-2')).toEqual(['stairs 11-1'])
    const doors = (level: '11-1' | '14-1' | '14-2') => list(level).filter((way) => way === 'door outdoors').length
    // One of Lower's is at the turn of the gymnasium's stair.
    expect([doors('11-1'), doors('14-1'), doors('14-2')]).toEqual([3, 3, 9])
    for (const to of ['lift 14-2', 'lift 14-3', 'stairs 14-2', 'stairs 14-3']) expect(list('14-1')).toContain(to)
    for (const [floor, off] of ways)
      for (const { kind, at, y, to } of off) {
        expect(feet.get(floor)!.under(...at, y, 0.2, 0.2)).toBeDefined()
        if (to.floor === 'outdoors') continue
        expect(feet.get(to.floor)!.under(...to.at, to.y, 0.2, 0.2)).toBeDefined()
        const back = ways.get(to.floor)!.filter((way) => way.kind === kind && way.to.floor === floor)
        expect(back.some((way) => Math.hypot(way.to.at[0] - at[0], way.to.at[1] - at[1]) < 0.01)).toBe(true)
      }
  })
  it('have stairs that go up and down again, onto the floor or the landing at both ends', () => {
    // The ends of each flight in the plan, half a metre out, with their heights over the level.
    const flights: [Storey, number, number, number, number, number, number][] = [
      // Beside the field house, from Lower to Main.
      ['14-1', -9.7, 38.4, 0, -12.1, 38.4, 1.2],
      ['14-2', -12.9, 40.9, -2.8, -8.1, 40.9, 0],
      // By the north door, up to the track.
      ['14-2', -4, -24.6, -4, 2.3, -24.6, 0],
      ['14-2', 2.6, -21.2, 0, -4, -21.2, 2],
      ['14-3', -4, -24.6, -2, 2.3, -24.6, 0],
      // By the lobby, through all three.
      ['14-1', 1.55, 38.5, 0, -2.1, 38.8, 1.6],
      ['14-2', -2, 40.7, -2.4, 2.7, 40.9, 0],
      ['14-2', 2.7, 38.5, 0, -2.1, 38.8, 2],
      ['14-3', -2.1, 40.7, -2, 2.7, 40.9, 0],
      // At the ends of the field house and the gymnasium.
      ['14-1', -69.85, 4.9, 0, -69.85, 9.1, 2.667],
      ['14-3', -71.35, 9.1, -5.333, -71.35, 4.9, -2.667],
      ['14-3', -69.85, 4.9, -2.667, -69.85, 9.1, 0],
      ['14-1', 46.5, 4.9, 0, 46.5, 9.1, 2.667],
      ['14-3', 45.05, 9.1, -5.333, 45.05, 4.9, -2.667],
      ['14-3', 46.5, 4.9, -2.667, 46.5, 9.1, 0],
      // To the platforms beside the weight room and the gymnasium.
      ['14-2', 11.5, 34.4, 0, 11.5, 31.1, 1.62],
      ['14-2', 11.5, -20, 0, 11.5, -16.8, 1.62],
      // The Forestry Laboratory's.
      ['11-1', -1.4, -14.95, 0, -3.8, -14.95, 1.088],
      ['11-2', -1.4, -14.95, -2.9, -3.8, -14.95, -1.812],
      ['11-2', -3.8, -16.15, -1.812, 0, -16.15, 0],
    ]
    for (const [floor, x, z, low, u, w, high] of flights)
      for (const [a, from, b, to] of [
        [[x, z], low, [u, w], high],
        [[u, w], high, [x, z], low],
      ] as const) {
        const name = [floor, ...a, 'to', ...b].join(' ')
        const [start, end] = [a, b].map((at) => campusSpot(venueOf(floor), at))
        const level = feet.get(floor)!.under(...start, base(floor) + from, 0.2, 0.2)
        expect(level, name).toBeDefined()
        const spot = feet.get(floor)!.walk([start[0], level!, start[1]], end[0] - start[0], end[1] - start[1])
        expect(Math.hypot(spot[0] - end[0], spot[2] - end[1]), name).toBeLessThan(0.15)
        expect(Math.abs(spot[1] - base(floor) - to), name).toBeLessThan(0.1)
      }
  })
  it('keep a runner on the track over the halls', () => {
    const track = feet.get('14-3')!
    const [from, to] = [campusSpot('14', [-40, 33]), campusSpot('14', [-40, 5])]
    const start = track.under(...from, base('14-3'), 0.2, 0.2)!
    const end = track.walk([from[0], start, from[1]], to[0] - from[0], to[1] - from[1])
    expect(end[1]).toBeCloseTo(start, 1)
    expect(Math.hypot(end[0] - to[0], end[2] - to[1])).toBeGreaterThan(10)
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

describe('a room under outdoor stairs', () => {
  /** Metres along the ramps of 07-239 to the east, and north of the walls beside them, from the stairs' centre. */
  const round = (along: number, north: number) => {
    const turn = (15.91 * Math.PI) / 180
    return spot(
      25.978 + along * Math.cos(turn) + north * Math.sin(turn),
      83.46 + along * Math.sin(turn) - north * Math.cos(turn),
    )
  }
  it('has only the smooth concrete over the ramps and the hall by 07-239', () => {
    for (const [along, height] of [
      [3, 2.54],
      [4, 2.99],
      [5, 3.45],
    ])
      for (const side of [-1, 1]) {
        const place = round(side * along, -1.2)
        const over = levels('ceiling', ...place)
        expect(over.length).toBeGreaterThan(0)
        for (const found of over) expect(Math.abs(found - height)).toBeLessThan(0.03)
        expect(levels('outside', ...place).filter((found) => found > -0.2 && found < height)).toEqual([])
      }
  })
  it('keeps the lower steps on the side of 07-239 where they are', () => {
    expect(levels('outside', ...round(0, 5)).some((height) => height > 0 && height < 2)).toBe(true)
  })
  it('has no blocks of the stairs beside the Cashier hanging in it', () => {
    for (const [x, z] of [
      [3.2, 43.5],
      [4.5, 42],
      [6, 42],
      [7.5, 45],
    ]) {
      const found = levels('outside', ...spot(x, z))
      expect(found.some((height) => height > 2.4)).toBe(true)
      expect(found.filter((height) => height > 0.1 && height < 2.2)).toEqual([])
    }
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
        if (to.floor !== 'outdoors') expect(feet.get(to.floor as Floor)!.under(...to.at, to.y, 0.2, 0.2)).toBeDefined()
      }
  }, 60_000)
})
