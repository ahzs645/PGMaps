import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { Trip } from './campus'
import type { StatsPacket } from './campusStats'
import { noRules, type CampusRules, type ClosedArea } from './campusRules'
import { insideMetres } from './areaShape'
import links from './link-edits.json'
import type { FloorLine, Storey } from './mapFloors'
import { readCampusTime } from './openHours'
import { planTrip, type PlannedTrip, type TripRequest } from './planTrip'
import obstacles from './route-obstacles.json'
import { apart, stepMap, type Spot } from './stepMap'
import { tautFloors, tautLine } from './tautLine'
import { campus, room, view, worker } from './visitorNetwork.testing'

const packet = JSON.parse(
  new TextDecoder().decode(gunzipSync(readFileSync(new URL('./campus-stats.bin', import.meta.url)))),
) as StatsPacket
const map = stepMap(packet, obstacles)
/** Directions with the way through the network, whose heights tell the steps and ramps. */
const whole: typeof view = {
  async directions(from, to, mode, signal) {
    const trip = await view.directions(from, to, mode, signal)
    const asked = { from, to, mode, closed: [], avoidSills: false }
    const { path } = (await worker.run!(worker.text, asked, signal)) as { path: Trip['path'] }
    return { ...trip, path }
  },
}
const at = readCampusTime('2026-07-14T06:00')!
const go = (from: string, to: string, rules: Partial<CampusRules> = {}, more: Partial<TripRequest> = {}) =>
  planTrip(
    {
      view: whole,
      campus,
      worker,
      from: room(from),
      to: room(to),
      profile: 'walk',
      outside: false,
      at,
      rules: { ...noRules, ...rules },
      stepMap: map,
      ...more,
    },
    new AbortController().signal,
  )
const long = (points: readonly Spot[]) => points.slice(1).reduce((sum, p, i) => sum + apart(points[i], p), 0)
const heading = (a: Spot, b: Spot) => (Math.atan2(a[1] - b[1], b[0] - a[0]) * 180) / Math.PI
/** Turns to one side and back within 4 m. */
function jogs({ points }: FloorLine) {
  let last: { at: Spot; degrees: number } | undefined
  let count = 0
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]]
    const degrees = ((heading(b, c) - heading(a, b) + 540) % 360) - 180
    if (Math.abs(degrees) < 20) continue
    if (last && last.degrees * degrees < 0 && apart(last.at, b) < 4) count++
    last = { at: b, degrees }
  }
  return count
}
const side = (a: Spot, b: Spot, c: Spot) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
/** The things on the floor that a line runs over, by position. */
function over({ storey, points }: FloorLine) {
  const rings = (obstacles as Partial<Record<Storey, number[][]>>)[storey] ?? []
  return rings.flatMap((ring, n) => {
    const corners = ring.flatMap((x, i): Spot[] => (i % 2 ? [] : [[x / 100, ring[i + 1] / 100]]))
    const met = points.slice(1).some((b, i) =>
      corners.some((c, k) => {
        const [a, d] = [points[i], corners[(k + 1) % corners.length]]
        return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
      }),
    )
    return met ? [n] : []
  })
}
const flat = (p: Spot) => [p[0], p[1]]

const trips = [
  ['08-S101', '09-205'],
  ['03-002', '08-440'],
  ['05-230', '04-424'],
  ['10-3520', '08-S302'],
  ['10-3608', '09-230'],
  ['07-153', '10-3026'],
  ['10-2602', '03-2059'],
  ['04-236', '09-272'],
]

describe('a trip drawn over open floor', () => {
  it('has far fewer jogs, and nothing else about it changes', async () => {
    let [before, after] = [0, 0]
    for (const [from, to] of trips) {
      const trip = await go(from, to)
      const { floors, walked, steps } = trip
      expect(floors.stretches.map((s) => s.storey)).toEqual(walked.map((s) => s.storey))
      walked.forEach((old, i) => {
        const drawn = floors.stretches[i]
        const [first, last] = [old.points[0], old.points.at(-1)!]
        // The line may go on into a lift, past where the network ends.
        for (const end of [first, last]) expect(drawn.points.map(flat)).toContainEqual(flat(end))
        const from = drawn.points.findIndex((p) => apart(p, first) < 1e-9)
        const to = drawn.points.map((p) => apart(p, last) < 1e-9).lastIndexOf(true)
        expect(long(drawn.points.slice(from, to + 1))).toBeLessThan(long(old.points) + 0.01)
        const known = over(old)
        expect(over(drawn).filter((n) => !known.includes(n))).toEqual([])
        before += jogs(old)
        after += jogs(drawn)
      })
      expect(steps.reduce((sum, s) => sum + (s.metres ?? 0), 0)).toBeCloseTo(trip.metres, 0)
      // One step's line ends where the next begins.
      floors.steps.forEach((line, i) => {
        const next = floors.steps[i + 1]
        if (!line || !next || line.arrival || line.storey !== next.storey) return
        if ([steps[i], steps[i + 1]].some((s) => s.message.startsWith('Take '))) return
        expect(apart(line.points.at(-1)!, next.points[0])).toBeLessThan(0.03)
      })
    }
    expect(before).toBeGreaterThan(25)
    expect(after).toBeLessThan(before * 0.4)
  })
  it('goes straight on out of the lobby between Buildings 08 and 09', async () => {
    const { floors } = await go('08-S101', '09-205')
    const hall = floors.stretches[0].points.filter(([x]) => x > 10.5 && x < 17)
    // The middle of the hallway is at z -55.5, which the line used to turn back from.
    expect(Math.max(...hall.map(([, z]) => z))).toBeLessThan(-57)
  })
  it('keeps the steps and ramps where they are', async () => {
    const { floors, walked } = await go('08-S101', '09-205')
    const climbs = (line: FloorLine) =>
      line.points
        .slice(1)
        .flatMap((p, i) => (Math.abs(p[2] - line.points[i][2]) > 0.02 ? [[line.points[i], p]] : []))
        .flat()
    const drawn = floors.stretches[0].points
    expect(climbs(walked[0]).length).toBeGreaterThan(2)
    for (const p of climbs(walked[0])) expect(Math.min(...drawn.map((q) => apart(p, q)))).toBeLessThan(0.2)
  })
  it('still goes through the added doorway by 03-3030', async () => {
    const added = links.links as CampusRules['links']
    const { floors } = await go('07-231', '03-3030', { links: added })
    const line = floors.stretches.find((s) => s.storey === '4')!
    const middle: Spot = [(added[0].from[0] + added[0].to[0]) / 2, (added[0].from[1] + added[0].to[1]) / 2]
    const nearest = Math.min(
      ...line.points.slice(1).map((b, i) => {
        const a = line.points[i]
        const t = ((middle[0] - a[0]) * (b[0] - a[0]) + (middle[1] - a[1]) * (b[1] - a[1])) / (apart(a, b) ** 2 || 1)
        const u = Math.max(0, Math.min(1, t))
        return apart(middle, [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])])
      }),
    )
    expect(nearest).toBeLessThan(0.6)
  })
  it('is not pulled across a closed area', async () => {
    const free = await go('08-S101', '09-205')
    // Across the straightened line and beside the old one.
    const area: ClosedArea = {
      id: 'spill',
      name: 'the wet floor',
      floor: '1',
      mode: 'closed',
      ring: [
        [12.6, -57.9],
        [13.4, -57.9],
        [13.4, -57.1],
        [12.6, -57.1],
      ],
    }
    const crosses = ({ floors }: PlannedTrip) =>
      floors.stretches.reduce(
        (sum, s) =>
          sum +
          insideMetres(
            s.points.map(([x, z]) => [x, z]),
            area.ring,
          ),
        0,
      )
    expect(crosses(free)).toBeGreaterThan(0.5)
    expect(crosses(await go('08-S101', '09-205', { areas: [area] }))).toBe(0)
  })
  it('has the same line on the outdoor map, between the same ends', async () => {
    const raw = await go('10-3608', '07-153', {}, { outside: true, stepMap: undefined })
    const trip = await go('10-3608', '07-153', {}, { outside: true })
    const [old, drawn] = [raw.overview!.indoor, trip.overview!.indoor]
    expect(drawn.length).toBe(old.length)
    expect(drawn.map((l) => [l[0], l.at(-1)])).toEqual(old.map((l) => [l[0], l.at(-1)]))
    expect(drawn).not.toEqual(old)
  })
  it('is the network’s own line where the open floor is not known', async () => {
    const { floors, walked } = await go('08-S101', '09-205', {}, { stepMap: undefined })
    expect(floors.stretches).toEqual(walked)
  })
})

describe('tautLine', () => {
  it('leaves a floor it has no plan of as it is', () => {
    const points: FloorLine['points'] = [
      [0, 0, 0],
      [1, 1, 0],
      [2, 0, 0],
    ]
    expect(tautLine(stepMap({ ...packet, storeys: [], open: [] }), '1', points).points).toEqual(points)
  })
  it('tells how much the drawn line turns by a step, and nothing of a line it does not have', async () => {
    const { walked } = await go('08-S101', '09-205', {}, { stepMap: undefined })
    const taut = tautFloors({ stretches: walked, thresholds: [], steps: [] }, map)
    const from = walked[0].points.findIndex(([x]) => x > 14)
    const ahead = { storey: '1' as const, points: walked[0].points.slice(from, from + 2) }
    expect(taut.turn(ahead, 0.5, 0.5)).toBeLessThan(20)
    expect(taut.turn({ storey: '2', points: ahead.points }, 5, 5)).toBeUndefined()
  })
})
