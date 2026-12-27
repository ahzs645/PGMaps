import { describe, expect, it } from 'vitest'
import { groundDistance } from '../dev-georeference/transforms'
import { fitCampus, original } from './alignment'
import campusGround from './campus-ground.json'
import { BURIED, courtyardPlaces, LAMP_HEIGHT, lampPosts } from './courtyard'
import { venueFrame } from './mapFloors'
import { bridges } from './bridgeDecks'
import { lightKinds, lights, ramps, shelters, stairs, standingPlaces, standingVertices, treads } from './outdoorPieces'

const frame = venueFrame('main', fitCampus(original))
const flights = [...stairs, ...ramps]
const flat = standingPlaces.map(() => 760)

/** The vertices within some metres of a place, as metres above 760. */
function near(vertices: Float32Array, at: [number, number], metres: number) {
  const [x, y, zero] = frame.locate(at, 760)
  const metre = Math.hypot(...frame.put(1, 0, 0))
  const heights: number[] = []
  for (let i = 0; i < vertices.length; i += 6)
    if (Math.hypot(vertices[i] - x, vertices[i + 1] - y) < metres * metre)
      heights.push((vertices[i + 2] - zero) / frame.metre)
  return heights
}

describe('Street lights, stairs and ramps', () => {
  it('stands each light on its ground at its own height', () => {
    // Those with a height of their own do not stand on the 760 m of this test.
    const own = new Set(flights.filter((piece) => 'low' in piece).map(({ id }) => id))
    const vertices = standingVertices(frame, false, flat, BURIED, own)
    for (const { kind, at } of lights) {
      const heights = near(vertices, at, lightKinds[kind].arm + 0.4)
      expect(Math.max(...heights)).toBeCloseTo(lightKinds[kind].height, 0)
      expect(Math.min(...heights)).toBeCloseTo(-BURIED, 1)
    }
  })

  it('climbs a step at a time, and follows the ground where that is steeper', () => {
    const start = courtyardPlaces.length + lights.length
    const top = (grounds: number[], piece: (typeof flights)[number]) =>
      Math.max(...near(standingVertices(frame, false, grounds, 0), piece.head, piece.width / 2 + 0.2)) - 1
    const [first] = stairs
    expect(top(flat, first)).toBeCloseTo(first.steps * 0.15, 1)
    const steep = flat.map((h, i) => (i >= start && i < start + 5 ? h + 0.5 * (i - start) : h))
    expect(top(steep, first)).toBeCloseTo(2, 1)
  })

  it('has a level landing between two flights where one was measured', () => {
    const steps = stairs.find(({ id }) => id === 'mccaffray-south')!
    const parts = treads(steps)
    expect(parts).toHaveLength(steps.steps + 1)
    expect([parts[0].from, parts.at(-1)!.to, parts.at(-1)!.up]).toEqual([0, 1, 1])
    for (const [i, { from }] of parts.entries()) if (i) expect(from).toBeCloseTo(parts[i - 1].to, 9)
    const landing = parts.filter(({ to, from }) => to - from > 0.2)
    expect(landing).toHaveLength(1)
    expect(landing[0].up).toBeCloseTo(10 / 19)
  })

  it('goes down to the lower doors of Neyoh in three flights, from a height of its own', () => {
    const steps = stairs.find(({ id }) => id === 'neyoh-passage')!
    const parts = treads(steps)
    expect(parts).toHaveLength(steps.steps + 2)
    for (const [i, { from, up }] of parts.entries()) {
      if (!i) continue
      expect(from).toBeCloseTo(parts[i - 1].to, 9)
      expect(up).toBeGreaterThanOrEqual(parts[i - 1].up)
    }
    const run = groundDistance(steps.foot, steps.head)
    const landings = parts.filter(({ to, from }) => (to - from) * run > 0.8)
    expect(landings.map(({ up }) => Math.round(up * steps.steps))).toEqual([4, 9])
    // The ground at 760 m says nothing about it.
    const top = Math.max(...near(standingVertices(frame, false, flat, 0), steps.head, steps.width / 2 + 0.1)) + 760
    expect(top).toBeCloseTo(campusGround.floor1 + steps.low! + steps.rise! + 0.05, 1)
  })

  it('runs a rail with loops on past both ends of its steps', () => {
    const steps = stairs.find(({ loops }) => loops)!
    const vertices = standingVertices(frame, false, flat, 0)
    for (const [end, other] of [
      [steps.foot, steps.head],
      [steps.head, steps.foot],
    ]) {
      const run = groundDistance(end, other)
      const past = (metres: number): [number, number] => [
        end[0] + ((end[0] - other[0]) * metres) / run,
        end[1] + ((end[1] - other[1]) * metres) / run,
      ]
      expect(near(vertices, past(0.9), 1).length).toBeGreaterThan(0)
      expect(near(vertices, past(1.6), 1)).toEqual([])
    }
  })

  it('keeps the steps over the rooms of 08 out of an open floor', () => {
    const { head, width } = stairs.find(({ id }) => id === 'building-08-west')!
    expect(Math.max(...near(standingVertices(frame, false, flat, BURIED), head, width / 2 + 0.2))).toBeGreaterThan(1.8)
    expect(near(standingVertices(frame, false, flat, 0), head, width / 2 + 0.2)).toEqual([])
  })

  it('stands the shelters on their ground', () => {
    const vertices = standingVertices(frame, false, flat, BURIED)
    for (const { at, kind, length, width } of shelters) {
      const heights = near(
        vertices,
        at,
        kind === 'bus' || kind === 'bike' ? width / 2 : Math.hypot(length, width) / 2 + 0.1,
      )
      expect(Math.max(...heights)).toBeGreaterThan(2)
      expect(Math.max(...heights)).toBeLessThan(
        {
          ...{ bus: 5, bike: 2.6, pavilion: 5.3, shed: 2.7, trailer: 3.6, gazebo: 3.4 },
          ...{ rotary: 11.4, arbour: 3, sculpture: 3.3 },
        }[kind],
      )
    }
  })

  it('arches each bridge from bank to bank, with its rails over the deck', () => {
    const first = standingPlaces.indexOf(bridges[0].from)
    // The far bank of each is half a metre higher.
    const banks = flat.map((h, i) => (i >= first && i < first + 2 * bridges.length && (i - first) % 2 ? h + 0.5 : h))
    const level = standingVertices(frame, false, flat, 0)
    const raised = standingVertices(frame, false, banks, 0)
    for (const { from, to, width, rise } of bridges) {
      const at = (t: number): [number, number] => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
      const run = groundDistance(from, to)
      expect(rise / run).toBeLessThan(0.1)
      const top = (vertices: Float32Array, t: number) => Math.max(...near(vertices, at(t), width / 2 + 0.2))
      const [start, crown] = [0, 0.5].map((t) => top(level, t))
      expect(crown - start).toBeGreaterThan(rise * 0.35)
      // The rails slope, so the highest point beside the far end can be a little way back.
      const climb = top(raised, 1) - top(level, 1)
      expect(climb).toBeGreaterThan(0.4)
      expect(climb).toBeLessThanOrEqual(0.501)
      expect(start).toBeGreaterThan(0.85)
      expect(start).toBeLessThan(1.3)
    }
  })

  it('keeps lights apart, so none is listed twice', () => {
    const all = [...lampPosts, ...lights.map(({ at }) => at)]
    for (const [i, a] of all.entries())
      for (const b of all.slice(i + 1)) expect(groundDistance(a, b)).toBeGreaterThan(4)
    expect(lightKinds.lantern.height).toBe(LAMP_HEIGHT)
  })

  it('has flights of a believable length and width', () => {
    for (const piece of flights) {
      const run = groundDistance(piece.foot, piece.head)
      expect(piece.width).toBeGreaterThanOrEqual(1)
      expect(run).toBeGreaterThan(1.2)
      // The older garden's are broad paved ones.
      const most = piece.id.startsWith('older-garden') ? 1 : 0.65
      if ('steps' in piece) expect(run / (piece.steps as number)).toBeLessThan(most)
    }
    expect(new Set(flights.map(({ id }) => id)).size).toBe(flights.length)
  })

  it('draws finite positions and colours in both appearances', () => {
    for (const dark of [false, true]) {
      const vertices = standingVertices(frame, dark, flat, BURIED)
      expect(vertices.every(Number.isFinite)).toBe(true)
      expect(vertices.every((v, i) => i % 6 < 3 || (v >= 0 && v <= 1))).toBe(true)
      // Two copies stay in memory while a floor is open.
      expect(vertices.byteLength).toBeLessThan(5e6)
    }
  })
})
