import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { containsPoint } from './roomAreas'
import { floorOf, lineOf } from './routeGraph'
import obstacles from './route-obstacles.json'
import { graph } from './visitorNetwork.testing'

type Storey = keyof typeof obstacles
type XZ = [number, number]
const pairs = (flat: readonly number[]) =>
  Array.from({ length: flat.length / 2 }, (_, i): XZ => [flat[2 * i] / 100, flat[2 * i + 1] / 100])
const rings = Object.fromEntries(Object.entries(obstacles).map(([floor, list]) => [floor, list.map(pairs)])) as Record<
  Storey,
  XZ[][]
>
const blocked = (floor: Storey, [x, z]: XZ) => containsPoint(rings[floor], x, z)
/** Every 5 cm along a line, both ends too. */
const along = (line: readonly XZ[]) =>
  line.slice(1).flatMap(([u, v], i): XZ[] => {
    const [x, z] = line[i]
    const n = Math.ceil(Math.hypot(u - x, v - z) / 0.05) || 1
    return Array.from({ length: n + 1 }, (_, k): XZ => [x + ((u - x) * k) / n, z + ((v - z) * k) / n])
  })

// Written by scripts/indoor-maps/route_obstacles.py. Run it again after the floor details change.
describe('what stands on the open floor', () => {
  it.each<[string, Storey, XZ, XZ]>([
    ['the parapet by 07-239', '1', [26, 84], [26, 87]],
    ['the screen by 05-137', '1', [42, -1.5], [42, 1]],
    ['the wall by 05-142', '1', [43, 18], [41.5, 22]],
    ['the curved steps between 07 and 08', '1', [3, -56], [3, -53]],
    ['the side steps between 07 and 08', '1', [6.8, -60.2], [9.6, -59.3]],
    ['the west steps of 09', '1', [17.6, -57.8], [20.2, -58.6]],
    ['a column by 07-301', '1', [55.5, 73.8], [56.7, 73.8]],
    ['the lockers that stand free in the Library', '1', [50.7, -14.5], [50.7, -12.5]],
    ['the stairs up from the Library hall', '2', [48, -2], [48, 6]],
  ])('has %s', (_, floor, from, to) => {
    const line = along([from, to])
    expect(line.some((at) => blocked(floor, at))).toBe(true)
    // There is a way past on either side.
    expect([from, to].map((at) => blocked(floor, at))).toEqual([false, false])
  })

  it('leaves every doorway of the walking network clear', () => {
    const doors = graph.e.filter((e) => e.k === 'door')
    expect(doors.length).toBeGreaterThan(150)
    const shut = doors.filter((e) => along(lineOf(graph, e)).some((at) => blocked(floorOf(graph, e.a) as Storey, at)))
    expect(shut.map((e) => [floorOf(graph, e.a), ...lineOf(graph, e)])).toEqual([])
  })

  it('stays inside the open floor of the walking statistics', () => {
    const file = readFileSync(new URL('./campus-stats.bin', import.meta.url))
    const { storeys, open } = JSON.parse(new TextDecoder().decode(gunzipSync(file))) as {
      storeys: string[]
      open: number[][][]
    }
    for (const [floor, list] of Object.entries(rings)) {
      const floors = open[storeys.indexOf(floor)].map((steps) => {
        const sum = [0, 0]
        return pairs(steps.map((step, i) => (sum[i % 2] += step)))
      })
      // The corners lie on its edge, give or take the rounding.
      const near = ([x, z]: XZ) =>
        [-0.1, 0, 0.1].some((dx) => [-0.1, 0, 0.1].some((dz) => containsPoint(floors, x + dx, z + dz)))
      expect(list.flat().filter((at) => !near(at))).toEqual([])
    }
  })
})
