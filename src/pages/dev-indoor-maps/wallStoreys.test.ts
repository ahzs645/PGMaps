import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { storeyWalls, wallLedges } from './exteriorShell'
import storeys from './wall-storeys.json'

const drawing = decodeOpenIndoorDrawing(
  gunzipSync(readFileSync(new URL('./campus-exterior.bin', import.meta.url)) as Uint8Array<ArrayBuffer>),
)
const FRAME = 0x305465
const bands = [0x8a9da9, 0x96abb4, 0xa7b8be]
function faces({ positions: p, colors: c, indices }: typeof drawing) {
  return Array.from({ length: indices.length / 3 }, (_, i) => {
    const corners = [...indices.slice(3 * i, 3 * i + 3)].map((v) => [p[3 * v], p[3 * v + 1], p[3 * v + 2]])
    const at = 3 * indices[3 * i]
    const heights = corners.map((v) => v[1])
    return {
      corners,
      colour: (c[at] << 16) | (c[at + 1] << 8) | c[at + 2],
      low: Math.min(...heights),
      high: Math.max(...heights),
    }
  })
}
const area = (rows: ReturnType<typeof faces>) =>
  rows.reduce((sum, { corners: [a, b, c] }) => {
    const [u, v] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])]
    return sum + Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
  }, 0)

it('starts a new wall colour just under the windows of each floor', () => {
  const before = faces(drawing)
  const painted = storeyWalls({ ...drawing, hidden: 0 }, storeys)
  const after = faces(painted)
  // The walls stay where they were.
  expect(area(after)).toBeCloseTo(area(before), 0)
  expect(after.length - before.length).toBeLessThan(9000)
  expect(painted.solidEnd).toBe(painted.indices.length)
  const sills = new Set(before.filter((f) => f.colour === FRAME).map((f) => Math.round(f.low * 1000)))
  for (const { floors } of storeys) for (const floor of floors) expect(sills, String(floor)).toContain(floor + 50)
  // Every block shows the colour of its top floor.
  for (const { ring, floors } of storeys) {
    const xs = ring.map((q) => q[0])
    const zs = ring.map((q) => q[1])
    const own = after.filter(
      ({ corners: [a] }) =>
        a[0] > Math.min(...xs) + 1 &&
        a[0] < Math.max(...xs) - 1 &&
        a[2] > Math.min(...zs) + 1 &&
        a[2] < Math.max(...zs) - 1,
    )
    expect(own.some((f) => f.colour === bands[floors.length - 1])).toBe(true)
  }
})

it('keeps the pieces of one wall together', () => {
  const [{ ring, floors }] = storeys
  const [x, z] = [0, 1].map((k) => ring.reduce((sum, q) => sum + q[k], 0) / ring.length)
  const wall = {
    positions: new Float32Array([x, 4.4, z, x + 1, 4.4, z, x + 1, 20, z, x, 20, z]),
    colors: new Uint8Array([...Array(4)].flatMap(() => [0x8a, 0x9d, 0xa9])),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    common: 6,
    solidEnd: 6,
  }
  const { walls, indices } = storeyWalls({ ...drawing, ...wall }, [
    {
      building: 'x',
      floors,
      ring: [
        [x - 2, z - 2],
        [x + 2, z - 2],
        [x + 2, z + 2],
        [x - 2, z + 2],
      ],
    },
  ])
  // Each piece knows the middle of the whole wall, so all of them get the same building.
  expect(walls.size).toBe(indices.length / 3)
  expect(walls.size).toBeGreaterThan(2)
  for (const [middle, , height] of walls.values()) {
    expect(middle).toBeCloseTo(x + 0.5, 3)
    expect(height).toBeCloseTo(15.6, 3)
  }
})

it('gives the narrow steps between two storeys the colour of their wall', () => {
  const walled = storeyWalls({ ...drawing, hidden: 0 }, storeys)
  const done = wallLedges(walled, storeys)
  expect(done.indices.length).toBe(walled.indices.length)
  const [before, after] = [faces(walled), faces(done)]
  const changed = after.filter((_, i) => done.indices[3 * i] !== walled.indices[3 * i])
  expect(changed.length).toBeGreaterThan(100)
  for (const { low, high, colour } of changed) {
    expect(high - low).toBeLessThan(0.01)
    expect(bands).toContain(colour)
  }
  expect(area(after)).toBeCloseTo(area(before), 3)
  // Roofs keep theirs.
  expect(area(changed)).toBeLessThan(0.05 * area(before))
  for (const i of done.walls.keys()) if (!walled.walls.has(i)) expect(done.walls.get(i)![2]).toBe(Infinity)
})
