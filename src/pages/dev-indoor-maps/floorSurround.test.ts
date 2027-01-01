import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import grid from './campus-ground.json'
import { groundReader } from './campusGround'
import { beside, besideWell, edgePoints, evened, floorSurround } from './floorSurround'
import outlines from './floor-outlines.json'
import { RAISED_FLOOR, storeyElevation, venueFrame } from './mapFloors'
import raisedWalls from './raised-walls.json'

const frame = venueFrame('main', fitCampus(original))
const survey = groundReader(grid, new Uint8Array(readFileSync(new URL('./campus-ground.bin', import.meta.url))))
const floors = ['1', '2', '3', '4'] as const

describe('the ground beside an open floor', () => {
  it('reads the ground square to each side', () => {
    for (const storey of floors) {
      const pieces = edgePoints(storey)
      expect(pieces.length).toBeGreaterThan(200)
      for (const [a, b] of pieces) {
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(1.6)
        expect(Math.hypot(...a.out)).toBeCloseTo(1, 6)
        expect((b.x - a.x) * a.out[0] + (b.z - a.z) * a.out[1]).toBeCloseTo(0, 6)
      }
    }
  })

  it('goes up to the ground where that is higher than the floor, and nowhere else', () => {
    const pieces = edgePoints('1')
    const level = storeyElevation('1')
    const ground = pieces.map(
      (piece) => piece.map((point) => survey(frame.at(...beside(point))) ?? 0) as [number, number],
    )
    const { vertices, sides } = floorSurround(frame, '1', false, pieces, ground)
    const high = ground.filter((pair, i) => Math.max(...pair) > level + (pieces[i][0].up ?? 0) + 0.25)
    // The north and west of the campus stand a storey over Floor 1.
    expect(high.length).toBeGreaterThan(200)
    expect(sides).toBe(high.length * 6)
    const tops = Array.from({ length: sides }, (_, i) => vertices[i * 6 + 2] / frame.metre)
    expect(Math.max(...tops)).toBeCloseTo(Math.max(...high.flat()), 1)
    expect(
      floorSurround(
        frame,
        '1',
        false,
        pieces,
        pieces.map(() => [0, 0] as const),
      ).sides,
    ).toBe(0)
  })

  it('turns the front of a side to the floor', () => {
    const line = edgePoints('1').slice(0, 1)
    const { vertices } = floorSurround(frame, '1', false, line, [[770, 770]])
    const [a, b, c] = [0, 1, 2].map((i) => [...vertices.slice(i * 6, i * 6 + 3)])
    const [u, v] = [b.map((n, i) => n - a[i]), c.map((n, i) => n - a[i])]
    const front = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2]]
    const [[p]] = line
    const [from, to] = [frame.put(p.x, p.z, 0), frame.put(p.x + p.out[0], p.z + p.out[1], 0)]
    const outwards = front[0] * (to[0] - from[0]) + front[1] * (to[1] - from[1])
    // South is down the map, so the map draws its shapes mirrored: this side of them is the front.
    expect(Math.sign(outwards)).toBe(1)
  })

  it('hides the floor from half a metre outside the walls, also at a corner', () => {
    const point = (x: number, z: number, out: readonly [number, number]) => ({ x, z, out })
    const pieces = [
      [point(0, 0, [0, 1]), point(1, 0, [0, 1])],
      [point(1, 0, [1, 0]), point(1, -1, [1, 0])],
    ] as const
    const { vertices, sides } = floorSurround(frame, '1', false, pieces, [
      [770, 770],
      [770, 770],
    ])
    const at = (corner: number) => [...vertices.slice(corner * 6, corner * 6 + 2)]
    const place = (x: number, z: number) => frame.put(x, z, 0).slice(0, 2)
    const near = (corner: number, x: number, z: number) =>
      at(corner).forEach((v, i) => expect(Math.abs(v - place(x, z)[i]) / frame.metre).toBeLessThan(0.05))
    expect(sides).toBe(12)
    near(1, 1, 0)
    near(sides, 0, 0.5)
    near(sides + 1, 1.5, 0.5)
    near(sides + 6, 1.5, 0.5)
    near(sides + 7, 1.5, -1)
  })

  it('evens the small steps of the ground and keeps a wall', () => {
    const line = Array.from({ length: 8 }, (_, i) => [i, i + 1].map((x) => ({ x, z: 0, out: [0, -1] as const })))
    const pieces = line.map(([a, b]) => [a, b] as const)
    const at = (x: number) => (x > 5 ? 764 : 762 + (x % 2) * 0.2)
    const even = evened(
      pieces,
      pieces.map(([a, b]) => [at(a.x), at(b.x)] as const),
    )
    even.slice(0, 5).forEach((pair) => pair.forEach((height) => expect(height).toBeCloseTo(762.2, 5)))
    expect(even[7]).toEqual([764, 764])
  })

  it('ends both sides at the lower ground at a corner by a retaining wall', () => {
    const point = (x: number, z: number, out: readonly [number, number]) => ({ x, z, out })
    const pieces = [
      [point(0, 0, [0, 1]), point(1, 0, [0, 1])],
      [point(1, 0, [1, 0]), point(1, -1, [1, 0])],
    ] as const
    expect(
      evened(pieces, [
        [761, 761],
        [765, 765],
      ]),
    ).toEqual([
      [761, 761],
      [761, 765],
    ])
    const [[, before], [after]] = evened(pieces, [
      [761, 761],
      [761.3, 761.3],
    ])
    expect(before).toBe(after)
  })

  it('goes on past a well dug beside the floor', () => {
    const pieces = Array.from({ length: 9 }, (_, i) => [i, i + 1].map((x) => ({ x, z: 0, out: [0, -1] as const }))).map(
      ([a, b]) => [a, b] as const,
    )
    const well = (x: number) => x > 3 && x < 7
    const even = evened(
      pieces,
      pieces.map(([a, b]) => [well(a.x) ? 760 : 765, well(b.x) ? 760 : 765] as const),
      ({ x }) => well(x),
    )
    even.flat().forEach((height) => expect(height).toBeCloseTo(765, 5))
    const beside04 = edgePoints('1').filter(([a]) => besideWell('1', a))
    expect(beside04.length).toBeGreaterThan(10)
    expect(edgePoints('2').some(([a]) => besideWell('2', a))).toBe(false)
  })

  it('measures the sides of the raised part of Floor 1 from its own height', () => {
    const raised = edgePoints('1').filter(([a]) => a.up)
    const long = raised.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.z - a.z), 0)
    // Round 08 and 10.
    expect(long).toBeGreaterThan(300)
    expect(raised.every(([a, b]) => a.up === RAISED_FLOOR && b.up === RAISED_FLOOR)).toBe(true)
    expect(edgePoints('2').some(([a]) => a.up)).toBe(false)
    // The rule in full, for every piece against every wall: along it, and no further from it than its outside wall.
    const walls = raisedWalls.map((wall) => wall.map((v) => v / 1000))
    const found = edgePoints('1').filter(([a, b]) =>
      walls.some(([cx, cz, dx, dz]) => {
        const [u, v] = [dx - cx, dz - cz]
        const [x, z] = [(a.x + b.x) / 2 - cx, (a.z + b.z) / 2 - cz]
        const across = Math.abs((b.x - a.x) * v - (b.z - a.z) * u)
        if (across > 0.2 * Math.hypot(b.x - a.x, b.z - a.z) * Math.hypot(u, v)) return false
        const t = Math.max(0, Math.min(1, (x * u + z * v) / (u * u + v * v)))
        return Math.hypot(x - t * u, z - t * v) < 0.7
      }),
    )
    expect(raised).toEqual(found)
    const [piece] = raised
    const level = storeyElevation('1') + RAISED_FLOOR
    const sides = (height: number) => floorSurround(frame, '1', false, [piece], [[height, height]]).sides
    expect(sides(level + 0.1)).toBe(0)
    expect(sides(level + 1)).toBe(6)
  })

  it('hides what is under the floor from outside, all along the outline', () => {
    const pieces = edgePoints('1')
    const level = storeyElevation('1')
    const { vertices, sides, hides } = floorSurround(
      frame,
      '1',
      false,
      pieces,
      pieces.map(() => [0, 0] as const),
    )
    expect(sides).toBe(0)
    expect(hides).toBe(pieces.length * 6)
    pieces.forEach(([{ up = 0 }], i) => {
      const heights = Array.from({ length: 6 }, (_, k) => vertices[6 * (6 * i + k) + 2] / frame.metre)
      // Clear of the floor itself, which has to show over it.
      expect(Math.max(...heights)).toBeLessThan(level + up)
      expect(Math.min(...heights)).toBeLessThan(level - 3)
    })
  })

  it('closes the gaps under the floor', () => {
    for (const storey of floors) {
      const { vertices, sides, hides } = floorSurround(frame, storey, false, [], [])
      const { gaps, drops = [] } = outlines[storey] as { gaps: number[][]; drops?: number[][] }
      expect(sides).toBe(drops.length * 6)
      expect(hides).toBe(sides)
      const height = (vertex: number) => vertices[6 * vertex + 2] / frame.metre - storeyElevation(storey) + 0.35
      gaps.forEach(([, , , , , , up = 0], i) => expect(height(hides + 3 * i)).toBeCloseTo(up / 10, 1))
      // The rest are upright sides between a higher gap and the lower ones, two triangles each.
      const rest = hides + 3 * gaps.length
      const count = vertices.length / 6 - rest
      expect(count % 6).toBe(0)
      const highest = Math.max(...gaps.map(([, , , , , , up = 0]) => up / 10))
      for (let i = rest; i < rest + count; i += 6) {
        expect(height(i)).toBeCloseTo(0, 1)
        expect(height(i + 2)).toBeGreaterThan(0)
        expect(height(i + 2)).toBeLessThan(highest + 0.1)
      }
    }
  })
})
