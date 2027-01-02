import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gatePosts } from '@/lib/foldingGate/foldingGate'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import * as materials from '../buildingMaterials'
import type { Floor } from '../campus'
import ground from '../campus-ground.json'
import { closedDoors, closedFaces, floorDoors } from '../closedBuildings'
import { mainOpenings } from '../doorOpenings'
import seenDoors from '../door-leaves.json'
import type { WallDoor } from '../exteriorDoors'
import { fromHall, type Theatre } from '../hallFrames'
import { halls } from '../indoorMaterials'
import { indoorRow } from '../indoorPalette'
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
import { gatesIn, withGates } from './gates'
import { mainFrame } from './outdoors'
import type { Part } from './part'
import type { RoomWindows } from './roomWindows'
import { solids } from './solid'
import { NO_SEAT, seatParts, seatShows, tablesShown } from './seats'
import { stairWells } from './stairWells'
import { flightShift, slabOf, standsAt, zeroOf } from './storeys'
import { campusSpot, drawnSpot } from './venueFrames'
import { doorAhead, facing } from './ways'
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
const doors = JSON.parse(floorDoors(network)) as WallDoor[]
const closed = closedFaces(floorDoors(network), materials)
const inner: RoomWindows = json('room-windows.json')
const parts = indoorParts({ floor: '1', drawings, closed, doors, inner })
const stand = footing(solids(parts))
const spot = (x: number, z: number) => {
  const [east, south] = mainFrame.put(x, z, 0)
  return [east / mainFrame.metre, south / mainFrame.metre] as const
}
/** The heights over Floor 1 where an upright line through a place meets the level faces of a part. */
function levels(id: string, x: number, z: number, of: readonly Part[] = parts) {
  const { positions: p } = of.find((part) => part.id === id)!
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

/** The parts that a level line from one place to another goes through, `up` over Floor 1. */
function across(of: readonly Part[], up: number, [ax, az]: number[], [bx, bz]: number[]) {
  const y = ground.floor1 + up
  const [dx, dz] = [bx - ax, bz - az]
  return of.flatMap(({ id, positions: p }) => {
    for (let i = 0; i < p.length; i += 9) {
      if (Math.min(p[i + 1], p[i + 4], p[i + 7]) > y || Math.max(p[i + 1], p[i + 4], p[i + 7]) < y) continue
      const [ux, uy, uz] = [0, 1, 2].map((k) => p[i + 3 + k] - p[i + k])
      const [vx, vy, vz] = [0, 1, 2].map((k) => p[i + 6 + k] - p[i + k])
      const [hx, hy, hz] = [-dz * vy, dz * vx - dx * vz, dx * vy]
      const size = ux * hx + uy * hy + uz * hz
      if (Math.abs(size) < 1e-9) continue
      const [sx, sy, sz] = [ax - p[i], y - p[i + 1], az - p[i + 2]]
      const m = (sx * hx + sy * hy + sz * hz) / size
      const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux]
      const n = (dx * qx + dz * qz) / size
      const t = (vx * qx + vy * qy + vz * qz) / size
      if (m >= 0 && n >= 0 && m + n <= 1 && t >= 0 && t <= 1) return [id]
    }
    return []
  })
}

/** The same parts, but only the triangles within a metre of a place's own square, to look at many places quickly. */
function near(of: readonly Part[], size = 4) {
  const squares = new Map<string, Map<Part, number[]>>()
  for (const part of of)
    for (let i = 0, p = part.positions; i < p.length; i += 9) {
      const span = (k: number) => {
        const all = [p[i + k], p[i + 3 + k], p[i + 6 + k]]
        return [Math.floor((Math.min(...all) - 1) / size), Math.floor((Math.max(...all) + 1) / size)]
      }
      const [[west, east], [north, south]] = [span(0), span(2)]
      for (let x = west; x <= east; x++)
        for (let z = north; z <= south; z++) {
          const key = `${x} ${z}`
          const square = squares.get(key) ?? new Map<Part, number[]>()
          const list = square.get(part) ?? []
          for (let n = 0; n < 9; n++) list.push(p[i + n])
          squares.set(key, square.set(part, list))
        }
    }
  return (x: number, z: number): Part[] => {
    const square = squares.get(`${Math.floor(x / size)} ${Math.floor(z / size)}`)
    return of.map((part) => ({ ...part, positions: Float32Array.from(square?.get(part) ?? []) }))
  }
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
    expect(triangles).toBeLessThan(590_000)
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

  it('has no wall between the main hall and the great stairs', () => {
    // Floor 2's drawing closes its opening over them with sides that go down to Floor 1.
    const { positions: p } = parts.find(({ id }) => id === 'floor')!
    let tall = 0
    for (let i = 0; i < p.length; i += 9) {
      const heights = [p[i + 1], p[i + 4], p[i + 7]].map((y) => y - ground.floor1)
      const wide = Math.max(
        Math.hypot(p[i] - p[i + 3], p[i + 2] - p[i + 5]),
        Math.hypot(p[i] - p[i + 6], p[i + 2] - p[i + 8]),
      )
      if (Math.min(...heights) < 0.1 && Math.max(...heights) > 4.3 && wide > 20) tall++
    }
    expect(tall).toBe(0)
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

  it('has the folding gate of the Bookstore, which stops one only while it is shut', () => {
    const gates = gatesIn(parts)
    expect(gates).toHaveLength(1)
    // The middle of it, a step before it and a step past it.
    const { at, way } = gatePosts(gates[0], 0)[gates[0].panels / 2]
    const [nx, nz] = [way[1], -way[0]]
    const [x, z] = [at[0] - nx, at[1] - nz]
    const y = stand.under(x, z, ground.floor1 + 0.3)!
    expect(y).toBeCloseTo(gates[0].foot, 1)
    const past = (open: number) => {
      const end = withGates(stand, gates, () => open).walk([x, y, z], 2 * nx, 2 * nz)
      return (end[0] - x) * nx + (end[2] - z) * nz
    }
    expect([past(0) < 0.75, past(1) > 1.9]).toEqual([true, true])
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

describe('a room with walls and nothing over them', () => {
  it('ends them level where its list says, and not the wall of the building behind it', () => {
    // The coffee shop in Building 10 stands 1.04 m over Floor 1 with its back to a wall, and its front is 2.45 m high.
    const inside = spot(2.5, -162.4)
    const walls = (up: number, to: readonly [number, number]) =>
      across(parts, up, [...inside], [...to]).includes('walls')
    const [front, back] = [spot(5.3, -161.8), spot(-0.8, -163.3)]
    expect([1.2, 3.3, 3.7, 4.6].map((up) => walls(up, front))).toEqual([true, true, false, false])
    expect([1.2, 3.3, 3.7, 4.6].map((up) => walls(up, back))).toEqual([true, true, true, true])
  })
})

describe('the way out of a floor', () => {
  const built = { '1': parts, '2': indoorParts({ floor: '2', drawings, closed, doors, inner }) }
  const feet = { '1': stand, '2': footing(solids(built['2'])) }
  const main = (['1', '2'] as const).flatMap((floor) =>
    doors.filter(({ venue, storey }) => venue === 'main' && storey === floor).map((door) => ({ floor, door })),
  )
  /** What an upright rectangle's middle line meets between two places, by part. */
  const between = (of: readonly Part[], from: readonly number[], to: readonly number[], height: number) =>
    of.flatMap(({ id, positions: p }) => {
      if (id !== 'walls') return []
      const met: number[] = []
      const [dx, dz] = [to[0] - from[0], to[1] - from[1]]
      for (let i = 0; i < p.length; i += 9) {
        const cut: number[][] = []
        for (let k = 0; k < 3; k++) {
          const [a, b] = [i + 3 * k, i + 3 * ((k + 1) % 3)]
          if (p[a + 1] < height === p[b + 1] < height) continue
          const t = (height - p[a + 1]) / (p[b + 1] - p[a + 1])
          cut.push([p[a] + t * (p[b] - p[a]) - from[0], p[a + 2] + t * (p[b + 2] - p[a + 2]) - from[1]])
        }
        if (cut.length < 2) continue
        const [[ax, az], [bx, bz]] = cut
        const [sa, sb] = [ax * dz - az * dx, bx * dz - bz * dx]
        if (sa > 0 === sb > 0) continue
        const t = sa / (sa - sb)
        const along = ((ax + t * (bx - ax)) * dx + (az + t * (bz - az)) * dz) / (dx * dx + dz * dz)
        if (along > 0 && along < 1) met.push(along)
      }
      return met
    })
  it('has doors that stand on it, with nothing drawn across them', () => {
    expect(main.length).toBeGreaterThan(20)
    for (const { floor, door } of main) {
      const { id, at, out, sill } = door
      const [inside, wall] = [1, 0].map((back) => spot(at[0] - back * out[0], at[1] - back * out[1]))
      const height = ground.floor1 + sill
      const under = feet[floor].under(...inside, height + 0.3)
      expect(Math.abs((under ?? NaN) - height), id).toBeLessThan(0.12)
      expect(between(built[floor], inside, wall, height + 1.5), id).toEqual([])
    }
  })
  it('is a walk into any of its doors', () => {
    for (const floor of ['1', '2'] as const)
      for (const way of indoorWays(network, floor, graph, drawings).filter(({ kind }) => kind === 'door')) {
        const { at, y, to } = way
        const run = Math.hypot(to.at[0] - at[0], to.at[1] - at[1])
        let foot: Parameters<typeof doorAhead>[1] = [at[0], feet[floor].under(...at, y, 0.6, 1.2)!, at[1]]
        for (let i = 0; i < 40 && !doorAhead([way], foot, facing(way, 0)); i++)
          foot = feet[floor].walk(foot, ((to.at[0] - at[0]) / run) * 0.05, ((to.at[1] - at[1]) / run) * 0.05)
        expect(doorAhead([way], foot, facing(way, 0)), `a door by ${at.map(Math.round).join()}`).toBe(way)
      }
    // Its porch's glass is well in front of the drawing's door, and one goes out past that.
    const porch = doors.find(({ id }) => id === '03-1052')!
    const outside = indoorWays(network, '2', graph, drawings).map(({ to }) => to.at)
    const past = spot(porch.at[0] + 2.9 * porch.out[0], porch.at[1] + 2.9 * porch.out[1])
    expect(Math.min(...outside.map((at) => Math.hypot(at[0] - past[0], at[1] - past[1])))).toBeLessThan(0.5)
  })
  it('has a vestibule floor all the way to 04-260', () => {
    const { at, out, sill } = doors.find(({ id }) => id === '04-260')!
    for (const back of [0.3, 1, 1.7, 2.4, 3]) {
      const under = feet['2'].under(...spot(at[0] - back * out[0], at[1] - back * out[1]), ground.floor1 + sill + 0.3)
      expect(Math.abs((under ?? NaN) - ground.floor1 - sill), `${back} m in`).toBeLessThan(0.12)
    }
  })
  it('looks down into the Winter Garden from Floor 2, with nothing across it', () => {
    const garden = halls.find(({ id }) => id === 'winter-garden')!
    for (const [t, u] of [
      [-6, 0],
      [-3, 2],
      [2, 0],
      [-8, -2],
    ]) {
      // prettier-ignore
      const [x, z] = spot(...fromHall(garden, t, u))
      for (const id of ['outside', 'ceiling', 'floor', 'halls'])
        expect(
          levels(id, x, z, built['2']).filter((height) => height > 3.2 && height < 6),
          `${id} at ${t}, ${u}`,
        ).toEqual([])
    }
    // The wall over the door on Floor 1 ends at the gallery, and does not go up to the roof.
    const [one, two] = [fromHall(garden, 4.8, -2.6), fromHall(garden, 6, -2.6)].map((at) => spot(...at))
    expect(between(built['2'], one, two, ground.floor1 + 6.5)).toEqual([])
    // The walls under its landing end there.
    const [from, to] = [fromHall(garden, 6.4, -2), fromHall(garden, 4.4, -2)].map((at) => spot(...at))
    expect(between(built['2'], from, to, ground.floor1 + 5)).toEqual([])
  })
  it('has the whole roof of the Winter Garden from Floor 1 and from Floor 2', () => {
    const garden = halls.find(({ id }) => id === 'winter-garden')!
    // Beside the skylight over the stairs, and past its end.
    for (const at of [
      [8, 3],
      [11, 0.5],
      [11, -3],
    ])
      for (const of of [parts, built['2']]) {
        const [x, z] = spot(...fromHall(garden, at[0], at[1]))
        const boards = levels('halls', x, z, of).filter((height) => height > 9)
        expect(boards.length, String(at)).toBeGreaterThan(0)
        for (const id of ['outside', 'ceiling'])
          expect(
            levels(id, x, z, of).filter((height) => height > 6 && height < Math.max(...boards)),
            `${id} at ${at}`,
          ).toEqual([])
      }
  })
  it('has nothing under the roof of the Student Street', () => {
    const street = halls.find(({ id }) => id === 'student-street')!
    // The drawings of the upper floors have the first exterior's skylight there.
    for (const t of [-9, -4, 1]) {
      const [x, z] = spot(...fromHall(street, t, 0.4))
      expect(levels('glass', x, z).filter((height) => height > 3)).toEqual([])
    }
  })
})

describe('the flights between two floors', () => {
  it('reach from one floor to the other', () => {
    const up = indoorWays(network, '2', graph, drawings).filter(({ kind, to }) => kind === 'stairs' && to.floor === '3')
    // The floors are 4.2 m and more apart, where the drawings have 3 m.
    const high = slabOf('2') + 4.2
    const { positions: p } = indoorParts({ floor: '2', drawings, closed, doors, inner }).find(
      ({ id }) => id === 'floor',
    )!
    let joined = 0
    for (const { at } of up) {
      const heights: number[] = []
      for (let i = 0; i < p.length; i += 9)
        if (Math.hypot(p[i] - at[0], p[i + 2] - at[1]) < 6 && Math.abs(p[i + 1] - p[i + 4]) < 1e-3)
          heights.push(p[i + 1] - ground.floor1)
      if (heights.some((height) => height > high - 0.3)) joined++
    }
    expect(up.length).toBeGreaterThan(10)
    expect(joined / up.length).toBeGreaterThan(0.8)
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

describe('a window that the closed building has and the floor drawing has not', () => {
  const second = indoorParts({ floor: '2', drawings, closed, doors, inner })
  // From photos 228 to 440 of 21 December 2026, whose cameras look out through these.
  it.each([
    ['the main hall', '1', 1.7, [14, 33.5], [15.6, 39.3]],
    ['over the doors of the main hall', '1', 3, [14.4, 33.8], [15.8, 38.5]],
    ['the hallway by the courtyard', '1', 1.1, [9.2, 75], [14.6, 76.54]],
    ['Floor 2 of Building 06', '2', 5.7, [0.9, 107.3], [3.2, 108.6]],
    // The lounge by 07-239, under and over the bar across its windows, from photos 337 to 339 and the plan.
    ['the lounge, to the north', '1', 1.1, [17, 82.5], [17.6, 77.5]],
    ['the lounge, to the north, over the bar', '1', 3, [17, 82.5], [17.6, 77.5]],
    ['the lounge, to the east', '1', 3, [11, 77.6], [15.8, 76.2]],
    ['by the doors of the lounge', '1', 1.1, [10.5, 72.8], [14.5, 71.6]],
  ] as const)('is open from inside, but for its glass: %s', (_, floor, up, from, to) => {
    const met = across(floor === '1' ? parts : second, up, [...from], [...to])
    expect(met).toContain('outside-glass')
    expect(met.filter((id) => id === 'walls' || id === 'outside')).toEqual([])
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

describe('a hallway with a measured ceiling', () => {
  // Places under the wood panels, from the photos of 21 and 22 December 2026 laid flat on the ceilings.
  it.each([
    ['Floor 3 in the bend by the lockers', '3', 9.16, 3, [-10.2, 128.85]],
    ['Floor 3 by the lockers', '3', 9.16, 3, [-16.8, 130.65]],
    ['Floor 3 by the classrooms', '3', 9.16, 3, [-2.2, 117.2]],
    ['Floor 3 by the north window', '3', 9.16, 3, [6.0, 102.6]],
    ['Floor 3 past the blue wall', '3', 9.16, 3, [-26.8, 128.1]],
    // Its own ceiling is higher than the hallway's. A flat roof of the closed building hung under it.
    ['Floor 3 over stair 06-309', '3', 9.16, 3.33, campusSpot('main', [-7.3, 117.3])],
    ['Floor 2 in the lobby', '2', 4.42, 3.23, [3.9, 104.6]],
    ['Floor 1 before the lift', '1', 0, 3.2, [12.2, 95]],
  ] as const)(
    'has nothing hanging under it: %s',
    (_, floor, foot, height, [x, z]) => {
      const own = floor === '1' ? parts : indoorParts({ floor, drawings, closed, doors, inner })
      const over = own
        .flatMap(({ id }) => levels(id, x, z, own).map((y) => ({ id, y: y - foot })))
        .filter(({ y }) => y > 1.8)
        .sort((a, b) => a.y - b.y)
      expect(over[0].id).toBe('halls')
      expect(over[0].y).toBeCloseTo(height, 1)
    },
    60_000,
  )
})

describe('a measured ceiling over an open stair', () => {
  it('is the one seen from the floor under it, with no plain one', () => {
    // Over the stair from Floor 1 to the lobby of Building 06, from photos 406 to 411 of 21 December 2026.
    const [x, z] = [8, 101]
    const over = parts.flatMap(({ id }) => levels(id, x, z).map((y) => ({ id, y }))).filter(({ y }) => y > 5)
    expect(over.sort((a, b) => a.y - b.y)[0]).toEqual({ id: 'halls', y: expect.closeTo(7.65, 1) })
  })
})

describe('the opening behind the window by the table on Floor 3 of Building 06', () => {
  it('shows the stair under it, and the floor goes on before the window', () => {
    const own = indoorParts({ floor: '3', drawings, closed, doors, inner })
    // Places on the plan, which the walk has a little turned.
    const under = (...place: [number, number]) => {
      const [x, z] = campusSpot('main', place)
      return own
        .flatMap(({ id }) => (id === 'glass' ? [] : levels(id, x, z, own)))
        .filter((y) => y < 10)
        .sort((a, b) => b - a)
    }
    for (const [x, z] of [
      [7.2, 98.4],
      [8.4, 97.2],
    ] as const)
      expect(under(x, z)[0]).toBeLessThan(4.4)
    // Clear of the table and the seats by the window.
    expect(under(5.4, 102.8)[0]).toBeCloseTo(9.16, 1)
  }, 60_000)
})

describe('someone set down on a floor', () => {
  it("stands on Building 06's Floor 3, which is higher than the others', and not on the storey under it", () => {
    const floor = footing(solids(indoorParts({ floor: '3', drawings, closed, doors, inner })))
    // Along the hallway, where an address with only a place and a floor put people on Floor 2 or its ceiling.
    for (const [x, z] of [
      [-1.21, 115.34],
      [-0.68, 114.56],
      [-1.47, 115.67],
      [-2.2, 117.2],
      [-10.2, 128.85],
      [-16.8, 130.65],
    ] as const)
      expect(floor.under(x, z, standsAt('3', ...drawnSpot('main', [x, z])), 1.6, 3), `${x},${z}`).toBeCloseTo(
        ground.floor1 + 9.16,
        1,
      )
    expect(standsAt('3', 50, -100)).toBe(zeroOf('3') + slabOf('3'))
  })
  it.each(['main', '14', '11'] as const)('is at the same place on the drawing and the campus: %s', (venue) => {
    const [x, z] = drawnSpot(venue, campusSpot(venue, [-50, 130]))
    expect(x).toBeCloseTo(-50, 6)
    expect(z).toBeCloseTo(130, 6)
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
        for (const part of ['outside', 'yard'])
          expect(levels(part, ...place).filter((found) => found > -0.2 && found < height)).toEqual([])
      }
    // The steps beside the rooms were counted out by another way, and hung over the ramp.
    for (const along of [-4.6, -4.2, -3.8, -3.4, -3])
      for (const north of [-0.4, -0.8, -1.2])
        expect(levels('yard', ...round(along, north)).filter((found) => found > 0.1 && found < 2)).toEqual([])
  })
  it('has one wall between the ramp and 07-239, with the carpet up to it', () => {
    // The drawing has the wall twice. Its second one is gone, and so is the ledge at its foot.
    for (const along of [-3, -2.5, 2.5, 3])
      expect(levels('floor', ...round(along, 0.3)).filter((found) => found > -0.2 && found < 1)).toEqual([])
    // Nor do its side, or the foot of the stone outside, come through the carpet before the wall.
    const [centre, east, back] = [round(0, 0), round(1, 0), round(0, 1)]
    for (const { positions: p } of parts.filter(({ id }) => id === 'floor' || id === 'outside'))
      for (let i = 0; i < p.length; i += 3) {
        const height = p[i + 1] - ground.floor1
        if (height < -0.27 || height > 0.02) continue
        const [x, z] = [p[i] - centre[0], p[i + 2] - centre[1]]
        const along = Math.abs(x * (east[0] - centre[0]) + z * (east[1] - centre[1]))
        const north = x * (back[0] - centre[0]) + z * (back[1] - centre[1])
        expect(along > 2 && along < 3.2 && north > 0.21 && north < 0.41).toBe(false)
      }
  })
  it('keeps the lower steps on the side of 07-239 where they are', () => {
    // They stand beside the rooms, with the ground there.
    expect(levels('yard', ...round(0, 5)).some((height) => height > 0 && height < 2)).toBe(true)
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
      const far = Math.hypot(at[0] - to.at[0], at[1] - to.at[1])
      expect(far).toBeGreaterThan(1.95)
      expect(far).toBeLessThan(2.2)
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

describe('a window or an opening between two rooms', () => {
  const second = indoorParts({ floor: '2', drawings, closed, doors, inner })
  const third = indoorParts({ floor: '3', drawings, closed, doors, inner })
  const fourth = indoorParts({ floor: '4', drawings, closed, doors, inner })
  const built = { '1': parts, '2': second, '3': third, '4': fourth }
  it.each([
    ['1', '2', 19],
    ['2', '3', 20],
    ['3', '4', 14],
  ] as const)('leaves every flight from Floor %s to %s whole, from both ends', (lower, upper, count) => {
    const wells = stairWells(drawings, upper).filter((well) => well.upper === upper)
    expect(wells).toHaveLength(count)
    const [tread, riser] = [indoorRow('stair-tread'), indoorRow('stair-riser')]
    const gone: string[] = []
    for (const floor of [lower, upper]) {
      const by = near(built[floor].filter(({ id }) => id === 'floor'))
      for (const { foot, head, faces } of wells) {
        const heights = new Map<string, { want: number; met: boolean }>()
        for (const [a, b, c] of faces) {
          // The tops of its steps, not their undersides.
          if ((b[0] - a[0]) * (c[2] - a[2]) >= (c[0] - a[0]) * (b[2] - a[2])) continue
          if (a[1] < foot[1] + 0.03 || a[1] > head[1] - 0.03) continue
          const [x, z] = [0, 2].map((k) => (a[k] + b[k] + c[k]) / 3)
          const want = a[1] + flightShift(floor, upper, head[0], head[2], a[1])
          const [step, at] = [a[1].toFixed(2), spot(x, z)]
          const known = heights.get(step) ?? { want, met: false }
          known.met ||= levels('floor', ...at, by(...at)).some((y) => Math.abs(y - want) < 0.03)
          heights.set(step, known)
        }
        const all = [...heights.values()].sort((a, b) => a.want - b.want)
        // Each drawing can have a step where the other has the next one, so one alone is no gap.
        const ends = [foot, head].map(([, y]) => y + flightShift(floor, upper, head[0], head[2], y))
        const met = [ends[0], ...all.filter((one) => one.met).map((one) => one.want), ends[1]]
        const jump = Math.max(...met.slice(1).map((y, i) => y - met[i]))
        if (!(jump < 0.45))
          gone.push(`${foot.map((v) => v.toFixed(1)).join()} from Floor ${floor}: ${jump.toFixed(2)} m`)
      }
    }
    expect(gone).toEqual([])
    // The map gives every second step the colour of the fronts, and then steps look twice as high as they are.
    const { positions: p, surface } = built[lower].find(({ id }) => id === 'floor')!
    let tops = 0
    for (let i = 0; i < p.length; i += 9) {
      const row = Math.round(surface!.values[i + 2])
      if (row !== tread && row !== riser) continue
      const level = Math.max(p[i + 1], p[i + 4], p[i + 7]) - Math.min(p[i + 1], p[i + 4], p[i + 7]) < 0.01
      if (row === tread) tops++
      if (row === tread) expect(level).toBe(true)
    }
    expect(tops).toBeGreaterThan(100)
  })
  it('is open across the atrium of Building 03 from each of its floors', () => {
    const atrium = halls.find(({ id }) => id === 'mccaffray-atrium')!
    for (const floor of ['2', '3', '4'] as const)
      for (const t of [3, 9, 15, 26])
        for (const height of [10.3, 14.5]) {
          const up = height + atrium.floors[floor]
          const [from, to] = [-4.2, 4.2].map((u) => spot(...fromHall(atrium, t, u)))
          expect(across(built[floor], up, [...from], [...to]), `Floor ${floor}, ${t} m, ${height} m up`).toEqual([])
        }
  })
  it.each(['1', '2', '3', '4'] as const)('has no wall in front of its glass on Floor %s', (floor) => {
    const shut: string[] = []
    const by = near(built[floor].filter(({ id }) => ['floor', 'walls', 'glass'].includes(id)))
    let seen = 0
    for (const [x0, z0, x1, z1, name, ...posts] of inner.floors[floor]!) {
      const { low, high, frame, rails = [], panels = [] } = inner.styles[name]
      const run = Math.hypot(x1 - x0, z1 - z0)
      expect(high - low, name).toBeGreaterThan(0.5)
      expect(posts.every((post) => post > 0 && post < run)).toBe(true)
      if (!frame) continue
      // Beside its middle, where a post can stand, and clear of its rails and boards.
      const place = run * [0.5, 0.35, 0.65, 0.28].find((by) => posts.every((post) => Math.abs(post - run * by) > 0.06))!
      const up = [0.45, 0.6, 1.2, 2.3, 2.5].find(
        (y) =>
          y > low + 0.08 &&
          y < high - 0.08 &&
          rails.every((rail) => Math.abs(rail - y) > 0.06) &&
          panels.every(([from, to]) => y < from || y > to),
      )!
      const [u, w] = [(x1 - x0) / run, (z1 - z0) / run]
      const at = (across: number, along = place) => spot(x0 + u * along - w * across, z0 + w * along + u * across)
      const beside = by(...at(0))
      // One window goes on past the end of the landing that it stands on.
      const feet = [0.5, -0.5, 0.8, -0.8]
        .flatMap((across) => [place, 0.1 * run].flatMap((along) => levels('floor', ...at(across, along), beside)))
        .filter((y) => y > slabOf(floor) - 1.7 && y < slabOf(floor) + 2)
      if (!feet.length) continue
      seen++
      // One side of a window beside a stair is lower: it stands on one of the two.
      const met = feet.map((foot) => across(beside, foot + up, [...at(0.35)], [...at(-0.35)]))
      if (!met.some((ids) => ids.includes('glass') && !ids.includes('walls')))
        shut.push(`${name} at ${x0}, ${z0}: ${met.join(' or ')}`)
    }
    expect(seen).toBeGreaterThan(40)
    expect(shut).toEqual([])
  })
  // On the building plan, and from photos 57, 111, 236, 255 and 304.
  it.each([
    ['the study bay, over its table', '1', 1.6, [20.3, 31.2], [19.6, 28.5]],
    ['the café, over its counter', '1', 1.6, [2.6, 58], [0.8, 58.5]],
    ['stair 07-236, over its slope', '1', 2.6, [11.5, 97.4], [10.2, 96.7]],
  ] as const)('is open to %s', (_, floor, up, from, to) => {
    expect(across(built[floor], up, [...from], [...to])).not.toContain('walls')
  })
  it('leaves the study bay with a table that has a top', () => {
    const [x, z] = spot(19.5, 27.5)
    expect(levels('walls', x, z).filter((y) => y > 0.1 && y < 2)).toEqual([expect.closeTo(0.72, 1)])
  })
  it.each([
    ['its thin top', 0.7, [18.6, 32], [18.6, 30.5], true],
    ['its foot, set back under the top', 0.5, [18.6, 32], [18.6, 30.5], false],
    ['the foot itself', 0.5, [18.6, 32], [18.6, 29], true],
    ['nothing over the table round the column', 1.5, [17, 24.2], [17, 27.5], false],
    ['the wall with the bell behind the third one', 2, [25, 25.5], [25, 28], true],
  ] as const)('draws the tables of the study bay whole: %s', (_, up, from, to, wall) => {
    expect(across(parts, up, [...spot(from[0], from[1])], [...spot(to[0], to[1])]).includes('walls')).toBe(wall)
  })
  it('has the offices of Floor 4 closed to the atrium, but for their windows', () => {
    // Under their sills.
    expect(across(fourth, slabOf('4') + 0.05, [...spot(65.2, 159.1)], [...spot(67.2, 158.5)])).toContain('walls')
  })
  it('has the round rooms of Floor 2 end under their own ceiling, not at the roof of the atrium', () => {
    const from = spot(56.5, 158.5)
    const to = spot(57, 163)
    expect(across(second, slabOf('2') + 1.5, [...from], [...to])).toContain('walls')
    expect(across(third, slabOf('3') + 1.5, [...from], [...to])).not.toContain('walls')
    expect(levels('ceiling', ...spot(57, 164), second).some((y) => Math.abs(y - slabOf('2') - 3) < 0.05)).toBe(true)
  })
  it('has no wall of the rooms under the lecture theatre between its seats', () => {
    // 1.2 m over the row there.
    expect(across(third, 9.1, [...spot(-20, 121)], [...spot(-27.5, 116)])).not.toContain('walls')
    expect(across(second, slabOf('2') + 1.2, [...spot(-20, 121)], [...spot(-27.5, 116)])).toContain('walls')
  })
  it('has the wall by the Pride Centre blue up to the ceiling', () => {
    const { positions: p, surface } = third.find(({ id }) => id === 'walls')!
    const rows = new Set<number>()
    const [x, z] = spot(-15.2, 131.7)
    for (let i = 0; i < p.length; i += 9)
      if (Math.max(p[i + 1], p[i + 4], p[i + 7]) - ground.floor1 > 11 && Math.hypot(p[i] - x, p[i + 2] - z) < 4)
        rows.add(surface!.values[i + 2])
    expect(rows.has(indoorRow('blue-wall'))).toBe(true)
  })
  it('paints the wall over a door as the wall beside it', () => {
    const { positions: p, surface } = third.find(({ id }) => id === 'walls')!
    const rows = new Set<number>()
    // The birch door in the blue wall by the Pride Centre. Over its frame, under the ceiling, on the side of the hallway.
    const [x, z] = spot(-16.48, 131.55)
    const [hx, hz] = spot(-16.48, 130.55)
    const facesHall = (px: number, pz: number) => (px - x) * (hx - x) + (pz - z) * (hz - z) > 0.03
    // The underside of that wall is not painted.
    const over = ground.floor1 + 9.1 + 2.2
    for (let i = 0; i < p.length; i += 9) {
      const [cx, cy, cz] = [0, 1, 2].map((k) => (p[i + k] + p[i + k + 3] + p[i + k + 6]) / 3)
      if (cy > over && cy < over + 0.8 && Math.hypot(cx - x, cz - z) < 0.45 && facesHall(cx, cz))
        rows.add(surface!.values[i + 2])
    }
    expect(rows.has(indoorRow('blue-wall'))).toBe(true)
    expect(rows.has(indoorRow('plaster'))).toBe(false)
  })
  it('has a wall and a pinboard beside Over the Edge, where the plan has a narrow window', () => {
    const [from, to] = [spot(-25.8, 128.9), spot(-26.35, 130.6)]
    // 1.3 m over Floor 3 of Building 06.
    const passed = across(third, 9.1 + 1.3, [...from], [...to])
    expect(passed).toContain('walls')
    expect(passed).toContain('halls')
    expect(passed).not.toContain('glass')
  })
  it('has a skirting board in the hallway of Building 06, and none across its doorways', () => {
    for (const [floor, built] of [
      ['2', second],
      ['3', third],
    ] as const) {
      const { positions: p, surface } = built.find(({ id }) => id === 'walls')!
      const boards: number[][] = []
      for (let i = 0; i < p.length; i += 9)
        if (surface!.values[i + 2] === indoorRow('dark-metal'))
          boards.push([0, 1, 2].map((k) => (p[i + k] + p[i + k + 3] + p[i + k + 6]) / 3))
      expect(boards.length).toBeGreaterThan(100)
      for (const { at } of seenDoors.filter((door) => door.floor === floor)) {
        const [x, z] = spot(at[0], at[1])
        expect(boards.filter(([bx, , bz]) => Math.hypot(bx - x, bz - z) < 0.3)).toEqual([])
      }
    }
  })
  // Photos 265, 272, 274, 472 and 477, and the building plan.
  it.each([
    ['the front at the south end of the Student Street', '1', 1.2, [10.6, 30], [7.8, 30.8], []],
    ['the front of International Education', '1', 1.2, [7.4, 35.2], [6.8, 33.2], []],
    ['the first window of the Cashier', '1', 1.3, [7.7, 38.8], [8.1, 40.4], []],
    ['the second window of the Cashier', '1', 1.3, [4.6, 39.6], [5, 41.3], []],
    ['the folding screen by its column', '2', 1.2, [-55, 119.6], [-57.2, 120.1], []],
    ['the leaf of the sliding door', '2', 1.2, [-22.6, 131.6], [-22.1, 129.8], []],
    ['the way in beside that leaf', '2', 1.2, [-24.3, 131.2], [-23.8, 129.4], ['glass', 'halls']],
  ] as const)('has %s', (_, floor, up, from, to, none) => {
    const ids = across(built[floor], slabOf(floor) + up, [...spot(from[0], from[1])], [...spot(to[0], to[1])])
    expect(ids).not.toContain('walls')
    if (none.length) for (const id of none) expect(ids).not.toContain(id)
    else expect(ids).toContain('glass')
  })
  it('has nothing across the recess beside the Cashier, nor before the last pier of the Student Street', () => {
    expect(across(parts, 1.2, [...spot(10.6, 38.6)], [...spot(10.95, 40.2)])).toEqual([])
    expect(across(parts, 1.2, [...spot(11.2, 32.5)], [...spot(10, 32.85)])).toEqual(['halls'])
  })
  // Photo 272: a wall from the pier to the Cashier, 2.35 m up, and nothing of the old outside door under it.
  it('has a wall over the recess beside the Cashier, and nothing hanging in it', () => {
    const [from, to] = [[...spot(10.2, 37.8)], [...spot(10.95, 40.2)]] as const
    expect(across(parts, 2.8, [...from], [...to])).toContain('halls')
    for (const up of [0.4, 1.2, 1.97, 2.2]) expect(across(parts, up, [...from], [...to])).toEqual([])
    const hanging = parts.filter(({ id, positions }) => {
      if (!/^(outside|ceiling)/.test(id)) return false
      for (let i = 0; i < positions.length; i += 9) {
        const corners = [0, 3, 6].map((k) => [positions[i + k], positions[i + k + 1], positions[i + k + 2]])
        const middle = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3)
        const [x, z] = spot(10.6, 39.5)
        if (
          Math.hypot(middle[0] - x, middle[2] - z) < 0.6 &&
          middle[1] - zeroOf('1') > 0.2 &&
          middle[1] - zeroOf('1') < 2.3
        )
          return true
      }
      return false
    })
    expect(hanging.map(({ id }) => id)).toEqual([])
  })
  it('has the doors of the Canfor Theatre shut, and lets one walk through them', () => {
    const [from, to] = [spot(-9.6, 122.45), spot(-11.6, 123)]
    expect(across(second, slabOf('2') + 1.2, [...from], [...to])).toContain('doors')
    const feet = footing(solids(second))
    const height = feet.under(...from, zeroOf('2') + slabOf('2'), 0.3, 0.3)!
    const end = feet.walk([from[0], height, from[1]], to[0] - from[0], to[1] - from[1])
    expect(Math.hypot(end[0] - to[0], end[2] - to[1])).toBeLessThan(0.5)
  })
  describe('the Canfor Theatre', () => {
    const height = (h: number) => ground.floor1 + h
    const climb = (floor: '2' | '3', from: readonly [number, number], to: readonly [number, number], h: number) => {
      const feet = footing(solids(built[floor]))
      const [[x0, z0], [x1, z1]] = [spot(...from), spot(...to)]
      const count = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.1)
      let at: readonly [number, number, number] = [x0, height(h), z0]
      let highest = 0
      for (let i = 0; i < count; i++) {
        const next = feet.walk([...at], (x1 - x0) / count, (z1 - z0) / count)
        highest = Math.max(highest, Math.abs(next[1] - at[1]))
        at = next
      }
      return { left: Math.hypot(at[0] - x1, at[2] - z1), at: at[1] - ground.floor1, highest }
    }
    // The aisle east of the middle block, from the stage to the floor behind the back row.
    const [stage, back] = [
      [-15.9, 121.4],
      [-16.6, 107.2],
    ] as const
    it.each(['2', '3'] as const)('has an aisle that one walks up and down on Floor %s, in half steps', (floor) => {
      const up = climb(floor, stage, back, 4.4)
      expect(up.left).toBeLessThan(0.3)
      expect(up.at).toBeCloseTo(9.1, 1)
      expect(up.highest).toBeLessThan(0.25)
      const down = climb(floor, back, stage, 9.1)
      expect(down.left).toBeLessThan(0.3)
      expect(down.at).toBeCloseTo(4.4, 1)
    })
    it.each(['2', '3'] as const)('has its stage in sight from the back row on Floor %s', (floor) => {
      const ids = across(built[floor], 9.1 + 1.4, [...spot(-12.1, 108)], [...spot(-17.4, 121)])
      expect(ids.filter((id) => !id.startsWith('tablets'))).toEqual([])
    })
    it('has seats, with their tablets both ways, that no one is stopped by', () => {
      for (const floor of ['2', '3'] as const)
        for (const part of seatParts) expect(built[floor].filter(({ id }) => id === part)).toHaveLength(1)
      const seats = second.filter(({ id }) => seatParts.some((part) => part === id))
      expect(seats.every(({ passed }) => passed)).toBe(true)
      expect(seatParts.filter((part) => seatShows(part, 'seats'))).toEqual(['seats', 'tablets-folded'])
      expect(seatParts.filter((part) => seatShows(part, 'tablets'))).toEqual(['seats', 'tablets-out'])
      expect(seatParts.filter((part) => seatShows(part, 'steps'))).toEqual([])
      expect(seatShows('walls', 'steps')).toBe(true)
    })
    it('opens the table of one seat and leaves the others', () => {
      const [seats, away, open] = seatParts.map((part) => second.find(({ id }) => id === part)!)
      for (const { ones, positions } of [seats, away, open]) {
        expect(ones).toHaveLength(positions.length / 9)
        expect(new Set(ones!.filter((one) => one !== NO_SEAT)).size).toBe(312)
      }
      const [put, out] = solids([away, open])
      const turned = new Set([7])
      const shown = (theatre: Theatre) =>
        [put, out].map((part) => [...new Set(tablesShown(part, theatre, turned).ones)].sort((a, b) => a - b))
      expect(shown('seats').map(({ length }) => length)).toEqual([311, 1])
      expect(shown('seats')[1]).toEqual([7])
      expect(shown('tablets').map(({ length }) => length)).toEqual([1, 311])
      // The corners that show are those of that seat.
      const { indices } = tablesShown(out, 'seats', turned)
      const own = [...open.ones!.keys()].filter((i) => open.ones![i] === 7)
      expect(indices).toHaveLength(3 * own.length)
      expect(out.positions[3 * indices[0]]).toBeCloseTo(open.positions[9 * own[0]], 3)
    })
  })
  it('has no post of the drawing in the panes of the screens round the stairs beside the theatre', () => {
    const along = (from: readonly number[], to: readonly number[]) => [...spot(from[0], from[1]), ...spot(to[0], to[1])]
    // Just beside the frame on each side, over its foot.
    for (const [ax, az, bx, bz] of [
      along([-9.75, 120.1], [-8.3, 120.71]),
      along([-9.7, 120.33], [-8.35, 120.9]),
      along([-7.8, 120.0], [-5.0, 113.45]),
      // The same on the other side of the theatre.
      along([-23.93, 125.77], [-24.49, 127.06]),
      along([-23.72, 125.88], [-24.27, 127.16]),
      along([-24.85, 127.16], [-31.38, 124.36]),
    ])
      expect(across(third, slabOf('3') + 1.74 + 1.5, [ax, az], [bx, bz])).not.toContain('walls')
  })
  it.each(['stair-06-309', 'stair-06-318'])('has %s from Floor 2 to Floor 3 and back, with the same landing', (id) => {
    const hall = halls.find((one) => one.id === id)!
    const feet = footing(solids(third))
    const place = (t: number) => campusSpot('main', fromHall(hall, t, 0))
    const base = ground.floor1
    const [foot, landing, head] = [8.3, 4.05, -0.6].map(place)
    const walk = (from: readonly number[], low: number, ...to: (readonly number[])[]) => {
      let at = [from[0], feet.under(from[0], from[1], base + low, 0.3, 0.3)!, from[1]] as [number, number, number]
      return to.map(([x, z]) => (at = feet.walk(at, x - at[0], z - at[2]) as typeof at)[1] - base)
    }
    const up = walk(foot, 4.42, landing, head)
    expect(up[0]).toBeCloseTo(6.66, 1)
    expect(up[1]).toBeCloseTo(9.13, 1)
    const down = walk(head, 9.13, landing, foot)
    expect(down[0]).toBeCloseTo(6.66, 1)
    expect(down[1]).toBeCloseTo(4.42, 1)
  })
  it('has the stone of the piers in Building 07 up to the ceiling', () => {
    const stone = halls.flatMap((hall) => hall.parts.filter((part) => part.material === 'rubble-stone' && part.shape === 'beam')) // prettier-ignore
    expect(stone.length).toBeGreaterThan(3)
    for (const part of stone)
      if (part.shape === 'beam')
        for (const [[, , height]] of part.lines) expect(height + part.size[1] / 2).toBeCloseTo(4.1, 1)
  })
})
