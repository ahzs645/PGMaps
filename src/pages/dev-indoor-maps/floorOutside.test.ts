import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import type { Campus, Floor } from './campus'
import ground from './campus-ground.json'
import { withOutsideNow, withoutFloor } from './floorOutside'
import { dressFloor } from './indoorMaterials'
import { indoorRow } from './indoorPalette'
import { mainFloorScene, venueFrame } from './mapFloors'
import { modelRooms } from './modelNumbers'
import { withOutside } from './outside'
import { outsideOf } from './outsideGroups'
import { readDetails } from './roomAreas'
import { holds } from './shellSurfaces'
import visitor from './visitor.json'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[1-4]-.*\.bin$/.test(name),
})
const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }
const numbers = modelRooms(JSON.parse(read('model-numbers.json').toString()), visitor.sha256, directory)
const exterior = decodeOpenIndoorDrawing(gunzipSync(read('campus-exterior.bin')))
const frame = venueFrame('main', fitCampus(original))

type Drawing = ReturnType<typeof readFloor>
const floors = new Map<Floor, Drawing>()
function load(floor: Floor) {
  if (!floors.has(floor)) floors.set(floor, readFloor(floor))
  return floors.get(floor)!
}
function readFloor(floor: Floor) {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith('assets/' + floor + '-'))!]
  const details = readDetails(
    read('floor-details-' + floor + '.bin'),
    createHash('sha256').update(tile).digest('hex'),
    numbers.filter((r) => r.floor === floor),
  )
  return { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details }
}

/** The highest face straight over a point of the plan, in metres above Floor 1. */
function topAt({ details: { mesh } }: Drawing, x: number, z: number) {
  const { positions: p, indices } = mesh!
  let top = -Infinity
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2])
    if (Math.abs(area) < 1e-6) continue
    const u = ((x - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (z - p[a + 2])) / area
    const v = ((p[b] - p[a]) * (z - p[a + 2]) - (x - p[a]) * (p[b + 2] - p[a + 2])) / area
    if (u < 0 || v < 0 || u + v > 1) continue
    top = Math.max(top, p[a + 1] + u * (p[b + 1] - p[a + 1]) + v * (p[c + 1] - p[a + 1]))
  }
  return top
}
/** The middles of the old low tents, where the pyramids stand. */
const tents = [
  [18.656, 92.287],
  [27.248, 94.783],
]

describe.each(['simple', 'real'] as const)('the outside of an open floor, %s', (look) => {
  const now = (floor: Floor) => withOutsideNow(load(floor), floor, exterior, outsideOf('main'), look)

  it('has the pyramids in place of the low tents on Floor 2', () => {
    const { drawing } = now('2')
    for (const [x, z] of tents) {
      expect(topAt(load('2'), x, z)).toBeCloseTo(7.2, 1)
      expect(topAt(drawing, x, z)).toBeGreaterThan(8.2)
    }
  })

  it('leaves the closed exterior to show what ends under the open floor', () => {
    const { drawing } = now('4')
    for (const [x, z] of tents) {
      expect(topAt(load('4'), x, z)).toBeCloseTo(7.2, 1)
      expect(topAt(drawing, x, z)).toBe(-Infinity)
    }
  })

  it.each(['2', '3', '4'] as const)('keeps the rest of Floor %s as it is', (floor) => {
    const before = load(floor)
    const { drawing, own } = now(floor)
    const [old, mesh] = [before.details.mesh!, drawing.details.mesh!]
    expect(drawing.indices).toBe(before.indices)
    expect(mesh.positions.subarray(0, old.positions.length)).toEqual(old.positions)
    expect(mesh.solidEnd - mesh.common).toBe(old.solidEnd - old.common)
    expect(mesh.indices.length - mesh.solidEnd).toBe(old.indices.length - old.solidEnd)
    expect(Math.max(...mesh.indices.slice(-3))).toBeLessThan(mesh.positions.length / 3)
    expect(own!.first + own!.materials.length).toBe((before.positions.length + mesh.positions.length) / 3)
    // Nothing of the outside goes below the cut, where the closed exterior has it already.
    const from = { '2': 4.4, '3': 7.4, '4': 10.4 }[floor]
    own!.materials.forEach((name, i) => {
      if (name) expect(mesh.positions[old.positions.length + 3 * i + 1]).toBeGreaterThan(from - 0.01)
    })
  })
})

it('has nothing to replace on Floor 1', () => {
  const drawing = load('1')
  expect(withOutsideNow(drawing, '1', exterior, outsideOf('main'), 'simple')).toEqual({ drawing })
})

it('gives what it added its own materials', () => {
  const { drawing, own } = withOutsideNow(load('3'), '3', exterior, outsideOf('main'), 'real')
  const plain = mainFloorScene('3', drawing, directory, frame, false, undefined, 'plan', own)
  const { look } = dressFloor(plain, false)
  const k = own!.materials.findIndex(Boolean)
  expect(look!.kinds[own!.first + k]).toBe(indoorRow(own!.materials[k]))
  const height = plain.positions[3 * (own!.first + k) + 2] / frame.metre - ground.floor1
  expect(height).toBeGreaterThan(7.39)
  expect(height).toBeLessThan(12)
})

describe.each(['3', '4'] as const)('a building without Floor %s', (floor) => {
  const areas = withoutFloor[floor]!.map((area) => area.map((p) => [...p]))

  it('has no room of that floor', () => {
    const rooms = numbers.filter((room) => room.floor === floor)
    expect(rooms.length).toBeGreaterThan(30)
    const wrong = rooms.filter(({ at: [x, z] }) => areas.some((ring) => holds(ring, x, z)))
    expect(wrong.map(({ number }) => number)).toEqual([])
  })

  it('keeps its roof where that is over the cut', () => {
    const closed = withOutside(exterior, outsideOf('main'), 'simple')
    const { drawing, own } = withOutsideNow(load(floor), floor, exterior, outsideOf('main'), 'simple', closed)
    const outsideOnly = { details: { mesh: closed } } as unknown as Drawing
    // The ridge of the Agora, and on Floor 3 the middle of the Teaching and Learning Building's roof too.
    const places = [[-10, 71], ...(floor === '3' ? [[57, -87]] : [])]
    for (const [x, z] of places) {
      const top = topAt(outsideOnly, x, z)
      expect(top).toBeGreaterThan({ '3': 7.4, '4': 10.4 }[floor])
      expect(topAt(drawing, x, z)).toBeCloseTo(top, 3)
    }
    expect(own!.first + own!.materials.length).toBe(
      (load(floor).positions.length + drawing.details.mesh!.positions.length) / 3,
    )
  })
})
