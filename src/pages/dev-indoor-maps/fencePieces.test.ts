import { expect, it } from 'vitest'
import raw from './closed-areas.json'
import added from './campus-paths.json'
import trails from './trails.json'
import { withRing } from './accessMap'
import { checkAreas, newFence, type ClosedArea } from './campusRules'
import { alongFence, fenceThing, isFenced, middleOfFence, onFence, ontoFence, SPAN, stretches } from './fencePieces'
import type { Piece, Vector, XY } from './solids'
import { thingVertices } from './standing'

const [LNG, LAT] = [-122.8125, 53.8955]
const east = 111_300 * Math.cos((LAT * Math.PI) / 180)
/** From metres east and north. */
const at = (x: number, y: number): XY => [LNG + x / east, LAT + y / 111_300]
const ring = [at(0, 0), at(20, 0), at(20, 10), at(0, 10)]
const area = (fence: ClosedArea['fence']): ClosedArea => ({
  id: 'yard',
  name: 'Yard',
  floor: 'outdoors',
  ring,
  mode: 'closed',
  fence,
})
const far = (a: XY, b: XY) => Math.hypot((a[0] - b[0]) * east, (a[1] - b[1]) * 111_300)

it('has a fence round Lot C’s yard with the gate across its way in', () => {
  const [yard] = checkAreas(raw).items.filter(isFenced)
  const parts = stretches(yard)
  const [gate, ...others] = parts.filter((p) => p.gate)
  expect(others).toEqual([])
  expect(far(gate.from, gate.to)).toBeCloseTo(6, 1)
  // It closes all round.
  parts.forEach((p, i) => expect(far(p.to, parts[(i + 1) % parts.length].from)).toBeLessThan(0.05))
  const round = parts.reduce((sum, p) => sum + far(p.from, p.to), 0)
  expect(round).toBeGreaterThan(130)
  expect(round).toBeLessThan(165)
})

it('goes round the Residence Parking Lot but for the walk and the driveway', () => {
  const fences = checkAreas(raw).items.filter(isFenced)
  const [tall, west, middle, drive] = ['fence', 'low-fence-west', 'low-fence-middle', 'low-fence-east'].map((id) => {
    const parts = stretches(fences.find((area) => area.id === `residence-lot-${id}`)!)
    return [parts[0].from, parts[parts.length - 1].to]
  })
  expect(far(tall[0], west[0])).toBeLessThan(0.05)
  expect(far(tall[1], drive[1])).toBeLessThan(0.05)
  expect(far(west[1], middle[0])).toBeCloseTo(3.8, 0)
  expect(far(middle[1], drive[0])).toBeCloseTo(10.1, 0)
})

it('has a gate wherever a walking path goes through a fence', () => {
  const nodes = new Map(Object.entries(trails.nodes).map(([id, { coordinate }]) => [id, coordinate as XY]))
  for (const [id, place] of Object.entries(added.coordinates)) nodes.set(id, place as XY)
  const legs = [
    ...trails.edges.map(({ from, to }) => [from, to]),
    ...added.additions.flatMap(({ nodes: ids }) => ids.slice(1).map((id, i) => [ids[i], id])),
  ].flatMap(([a, b]) => (nodes.has(a) && nodes.has(b) ? [[nodes.get(a)!, nodes.get(b)!]] : []))
  expect(legs.length).toBeGreaterThan(500)
  const side = (a: XY, b: XY, p: XY) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]))
  const meet = (a: XY, b: XY, c: XY, d: XY) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)
  const crossed = checkAreas(raw)
    .items.filter(isFenced)
    .flatMap((area) =>
      stretches(area)
        .filter(({ from, to }) => legs.some(([a, b]) => meet(from, to, a, b)))
        .map(({ gate }) => [area.id, gate]),
    )
  expect(crossed).toEqual([
    ['community-garden-fence', true],
    ['compost-garden-fence', true],
  ])
})

it('puts posts no further apart than a panel, and leaves the gate whole', () => {
  const parts = stretches({ ring, fence: { ...newFence, gates: [{ at: at(10, 1), width: 6 }] } })
  for (const part of parts) if (!part.gate) expect(far(part.from, part.to)).toBeLessThan(SPAN + 0.01)
  const gate = parts.find((p) => p.gate)!
  expect(far(gate.from, at(7, 0))).toBeLessThan(0.02)
  expect(far(gate.to, at(13, 0))).toBeLessThan(0.02)
})

it('cuts a gate off at a corner, and keeps two gates apart', () => {
  const gates = [
    { at: at(1, 0), width: 4 },
    { at: at(3, 0), width: 4 },
  ]
  const parts = stretches({ ring, fence: { ...newFence, gates } }).filter((p) => p.gate)
  expect(parts.map((p) => Math.round(far(p.from, p.to)))).toEqual([3, 2])
})

it('finds the closest place on a fence and goes along it round the corners', () => {
  expect(onFence(ring, at(18, 4))).toMatchObject({ side: 1 })
  expect(far(ontoFence(ring, at(18, 4)), at(20, 4))).toBeLessThan(0.02)
  expect(far(alongFence(ring, at(19, 0), 3), at(20, 2))).toBeLessThan(0.02)
  expect(far(alongFence(ring, at(1, 0), -3), at(0, 2))).toBeLessThan(0.02)
  expect(far(middleOfFence(ring), at(10, 0))).toBeLessThan(0.02)
})

it('stands on the ground, and every kind can be drawn', () => {
  for (const kind of ['mesh', 'rails', 'boards'] as const) {
    const thing = fenceThing({ ...area(newFence), fence: { kind, height: 2, gates: [{ at: at(10, 0), width: 4 }] } })
    // A slope up to the east.
    const grounds = thing.places.map(([lng]) => (lng - LNG) * east * 0.1)
    const above: number[] = []
    thing.draw(
      (place, ground): Piece =>
        (x, _y, up) =>
          above.push(up + ground - ((place[0] - LNG) * east + x) * 0.1),
      grounds,
      0,
    )
    expect(Math.min(...above), kind).toBeGreaterThan(-0.02)
    expect(Math.max(...above), kind).toBeLessThan(2.4)
  }
})

it('waits for the ground under all of it', () => {
  const thing = fenceThing({ ...area(newFence), fence: newFence })
  const frame = { metre: 1, locate: ([x, y]: XY, up: number): Vector => [x, y, up] } as never
  const known: (number | undefined)[] = thing.places.map(() => 700)
  expect(thingVertices(frame, false, [thing], known, 0).length).toBeGreaterThan(0)
  known[3] = undefined
  expect(thingVertices(frame, false, [thing], known, 0)).toHaveLength(0)
})

it('takes the gates along when the whole area moves, not when a corner does', () => {
  const own = area({ ...newFence, gates: [{ at: at(10, 0), width: 4 }] })
  const moved = withRing(own, [at(5, 5), at(25, 5), at(25, 15), at(5, 15)])
  expect(far(moved.fence!.gates![0].at, at(15, 5))).toBeLessThan(0.05)
  const bent = withRing(own, [at(5, 5), ...ring.slice(1)])
  expect(bent.fence!.gates).toEqual(own.fence!.gates)
})

it('leaves the last side of an open fence out, for its posts and its gates', () => {
  const fence = { ...newFence, open: true as const }
  const parts = stretches({ ring, fence: { ...fence, gates: [{ at: at(10, 1), width: 6 }] } })
  expect(far(parts[0].from, ring[0])).toBeLessThan(0.02)
  expect(far(parts[parts.length - 1].to, ring[ring.length - 1])).toBeLessThan(0.02)
  expect(parts.filter((p) => p.gate)).toHaveLength(1)
  // A gate stops at the end, and is never put on the side without a fence.
  expect(far(alongFence(ring, at(1, 0), -3, true), ring[0])).toBeLessThan(0.02)
  expect(onFence(ring, at(0, 4), true).side).toBeLessThan(ring.length - 1)
})
