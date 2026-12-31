import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { isInside } from './areaShape'
import type { Campus, Floor } from './campus'
import type { StatsPacket } from './campusStats'
import { checkLinks, noRules } from './campusRules'
import placement from './floor-placement.json'
import { carRing, intoCars, liftCar, liftCars, type LiftCar } from './liftCars'
import linkEdits from './link-edits.json'
import { mainFloorScene, venueFrame, type FloorLine } from './mapFloors'
import { planTrip } from './planTrip'
import { floorOf, planOf } from './routeGraph'
import { readDetails } from './roomAreas'
import { shippedRules } from './shippedRules'
import { stepMap } from './stepMap'
import { campus, graph, room, view, worker } from './visitorNetwork.testing'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[B1-4]-.*\.bin$/.test(name),
})
function load(floor: Floor) {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith('assets/' + floor + '-'))!]
  const details = readDetails(read('floor-details-' + floor + '.bin'), createHash('sha256').update(tile).digest('hex'))
  return { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details }
}
type XZ = [number, number]
type Triangle = [XZ, XZ, XZ]
/** The tops of a floor's walls, as they are drawn. */
const wallsOf = new Map<string, Triangle[]>()
function walls(floor: Floor) {
  let found = wallsOf.get(floor)
  if (found) return found
  found = []
  const drawing = load(floor)
  const parts = [{ p: drawing.positions, c: drawing.colors, index: drawing.indices }]
  const { mesh } = drawing.details
  if (mesh) parts.push({ p: mesh.positions, c: mesh.colors, index: mesh.indices as Uint32Array<ArrayBuffer> })
  for (const { p, c, index } of parts)
    for (let i = 0; i < index.length; i += 3) {
      const at = [0, 1, 2].map((n) => index[i + n] * 3)
      const rgb = (c[at[0]] << 16) | (c[at[0] + 1] << 8) | c[at[0] + 2]
      if ((rgb !== 0xdeded9 && rgb !== 0x557e8c) || at.some((v) => p[v + 1] !== p[at[0] + 1])) continue
      found.push(at.map((v): XZ => [p[v], p[v + 2]]) as Triangle)
    }
  wallsOf.set(floor, found)
  return found
}
const holds = (tri: Triangle, [x, z]: number[]) => {
  const side = (a: XZ, b: XZ) => (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])
  const sides = [side(tri[0], tri[1]), side(tri[1], tri[2]), side(tri[2], tri[0])]
  return sides.every((s) => s >= 0) || sides.every((s) => s <= 0)
}
/** Metres to the first wall in a direction, looked at every centimetre. */
function reach(floor: Floor, from: number[], to: number[]) {
  const far = Math.hypot(to[0] - from[0], to[1] - from[1])
  const near = walls(floor).filter((t) => t.some((p) => Math.hypot(p[0] - from[0], p[1] - from[1]) < 12))
  for (let m = 0; m <= far; m += 0.01) {
    const p = [from[0] + ((to[0] - from[0]) * m) / far, from[1] + ((to[1] - from[1]) * m) / far]
    if (near.some((tri) => holds(tri, p))) return m
  }
  return Infinity
}
const rows = liftCars.flatMap((row) => row.floors.map((floor) => ({ row, floor: floor as Floor, name: row.lift })))
const away = ({ car, out }: LiftCar, along: number, across: number) => {
  const size = Math.hypot(out[0], out[1])
  const [x, z] = [out[0] / size, out[1] / size]
  return [car.at[0] + along * x - across * z, car.at[1] + along * z + across * x]
}

describe('the lifts', () => {
  it('are all here, each with one car on every floor it is drawn on', () => {
    for (const [floor, { lifts }] of Object.entries(placement.main))
      for (const [name] of lifts) expect(liftCar(String(name), floor), name + ' ' + floor).toBeDefined()
    for (const name of new Set(liftCars.map((l) => l.lift))) {
      const all = liftCars.filter((l) => l.lift === name).map((l) => l.car.at)
      // The basement's plan has its own small shift.
      for (const at of all) expect(Math.hypot(at[0] - all[0][0], at[1] - all[0][1]), name).toBeLessThan(0.4)
    }
  })

  it.each(rows)('$name on Floor $floor stands between the walls drawn for it', ({ row, floor }) => {
    const { car, door } = row
    expect(isInside(car.at, carRing(row))).toBe(true)
    expect(reach(floor, car.at, away(row, 0, car.wide / 2 - 0.1))).toBe(Infinity)
    expect(reach(floor, car.at, away(row, 0, 0.1 - car.wide / 2))).toBe(Infinity)
    // A wall on at least one side of it, and on the other where the shaft is no wider than the car.
    const sides = [1, -1].map((side) => reach(floor, car.at, away(row, 0, side * (car.wide / 2 + 0.4))))
    expect(Math.min(...sides)).toBeLessThan(car.wide / 2 + 0.2)
    if (!door) return
    // Its door is in the front, with no wall between the car and the landing.
    const [x, z] = [door[0] - car.at[0], door[1] - car.at[1]]
    const size = Math.hypot(row.out[0], row.out[1])
    expect((x * row.out[0] + z * row.out[1]) / size).toBeCloseTo(car.deep / 2, 1)
    expect(reach(floor, car.at, door)).toBe(Infinity)
    if (!row.at) return
    expect(reach(floor, door, row.at)).toBe(Infinity)
    expect(isInside(row.at, carRing(row))).toBe(false)
    const ahead = (row.at[0] - door[0]) * row.out[0] + (row.at[1] - door[1]) * row.out[1]
    expect(ahead).toBeGreaterThan(0.2)
  })

  it('have their landings on the network, on the way out', () => {
    for (const { row, floor } of rows) {
      if (!row.at || floor === 'B') continue
      const near = graph.e
        .filter((e) => e.k === 'elevator')
        .flatMap((e) => [e.a, e.b])
        .filter((v) => floorOf(graph, v) === floor)
        .map((v) => planOf([graph.v[v][0], -graph.v[v][1]]))
      expect(Math.min(...near.map((p) => Math.hypot(p[0] - row.at![0], p[1] - row.at![1])))).toBeLessThan(0.02)
    }
  })

  it('are drawn as a filled car with its badge in the middle', () => {
    const frame = venueFrame('main', fitCampus(original))
    const directory = { pick: () => undefined } as unknown as Campus['directory']
    const { lifts, positions, colours, common, indices } = mainFloorScene('4', load('4'), directory, frame, false)
    const row = liftCar('Lift 03', '4')!
    const { at } = lifts.find((l) => l.name === 'Lift 03')!
    const [x, y] = frame.put(row.car.at[0], row.car.at[1], 0)
    expect([at[0], at[1]]).toEqual([x, y])
    let area = 0
    for (let i = 0; i < common; i += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => indices[i + n] * 3)
      if ((colours[a] << 16) + (colours[a + 1] << 8) + colours[a + 2] !== 0x9a68b4) continue
      const [p, q, r] = [a, b, c].map((v) => [positions[v], positions[v + 1]])
      area += Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2
    }
    const cars = lifts.reduce((sum, { name }) => {
      const { wide, deep } = liftCar(name, '4')!.car
      return sum + wide * deep
    }, 0)
    const metre = Math.hypot(...frame.put(1, 0, 0))
    expect(area / metre ** 2).toBeCloseTo(cars, 1)
  })
})

const map = stepMap(JSON.parse(new TextDecoder().decode(gunzipSync(read('campus-stats.bin')))) as StatsPacket)
describe('a trip by lift', () => {
  it('is drawn through the door into the car on both floors, and measures the same', async () => {
    const rules = { ...noRules, links: checkLinks(linkEdits).items }
    const request = { view, campus, worker, rules, from: room('07-231'), to: room('03-3030'), profile: 'walk' as const }
    const trip = await planTrip({ ...request, outside: false }, new AbortController().signal)
    const row = liftCar('Lift 03', '4')!
    const up = trip.floors.stretches.findIndex((s) => s.storey === '4')
    const [below, above] = [trip.floors.stretches[up - 1], trip.floors.stretches[up]]
    const flat = ({ points }: FloorLine) => points.map(([x, z]) => [x, z])
    expect(flat(below).slice(-2)).toEqual([row.door, row.car.at])
    expect(flat(above).slice(0, 2)).toEqual([row.car.at, row.door])
    expect(Math.hypot(above.points[2][0] - row.at![0], above.points[2][1] - row.at![1])).toBeLessThan(0.01)
    expect([trip.floors.start, trip.floors.end]).toEqual([
      trip.floors.stretches[0],
      trip.floors.stretches[trip.floors.stretches.length - 1],
    ])
    const ride = trip.steps.findIndex((s) => /^Take the (lift|elevator)/.test(s.message))
    expect(flat(trip.floors.steps[ride]!)).toHaveLength(3)
    expect(flat(trip.floors.steps[ride + 1]!)[0]).toEqual(row.car.at)
    // On the floor it reaches, not a storey above it.
    for (const [, , height] of [...above.points, ...trip.floors.steps[ride + 1]!.points])
      expect(Math.abs(height)).toBeLessThan(1.5)
    expect(trip.steps.reduce((sum, s) => sum + (s.metres ?? 0), 0)).toBeCloseTo(trip.metres, 1)
  })
  it('turns the way someone walking out of Lift 03 does', async () => {
    const said = async (from: string, to: string) => {
      const request = { view, campus, worker, rules: shippedRules, from: room(from), to: room(to), stepMap: map }
      const trip = await planTrip({ ...request, profile: 'walk', outside: false }, new AbortController().signal)
      return trip.steps.map((s) => s.message).filter((message) => message.startsWith('Leave the lift'))
    }
    expect(await said('07-231', '03-3030')).toEqual(['Leave the lift and turn left, then left again'])
    expect(await said('03-3038', '07-231')).toEqual(['Leave the lift and turn right, on into building 07'])
  })
  it('leaves a line by the stairs beside a lift alone', () => {
    const { at } = liftCar('Lift 03', '1')!
    const line = (storey: '1' | '2', x: number): FloorLine => ({
      storey,
      points: [
        [x, 0, 0],
        [at![0], at![1], 0],
      ],
    })
    const floors = { stretches: [line('1', 0), line('2', 0)], thresholds: [], steps: [] }
    expect(intoCars(floors)).toBe(floors)
  })
})
