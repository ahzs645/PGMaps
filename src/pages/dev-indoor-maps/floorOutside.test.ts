import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { partAt, standsWhole } from './buildingParts'
import type { Campus, Floor } from './campus'
import ground from './campus-ground.json'
import { withOutsideNow } from './floorOutside'
import { dressFloor } from './indoorMaterials'
import { indoorRow } from './indoorPalette'
import { mainFloorScene, venueFrame } from './mapFloors'
import { modelRooms } from './modelNumbers'
import { outsideOf } from './outsideGroups'
import { readDetails } from './roomAreas'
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
/** The middle of each pyramid's ridge. The west one stands 1.5 m from the tent it replaced. */
const ridges = [
  [17.513, 92.572],
  [26.849, 95.297],
]

describe.each(['simple', 'real'] as const)('the outside of an open floor, %s', (look) => {
  const now = (floor: Floor) => withOutsideNow(load(floor), floor, exterior, outsideOf('main'), look)

  it('has the pyramids in place of the low tents on Floor 2', () => {
    const { drawing } = now('2')
    for (const [x, z] of tents) {
      expect(topAt(load('2'), x, z)).toBeCloseTo(7.2, 1)
      expect(topAt(drawing, x, z)).toBeGreaterThan(7.4)
    }
    for (const [x, z] of ridges) expect(topAt(drawing, x, z)).toBeCloseTo(9.95, 1)
  })

  it('hangs no window on Floor 2 whose wall it leaves out', () => {
    // The long walls of the Winter Garden go with its roof. Their windows once hung in the air beside the stairs.
    const [origin, along] = [
      [-25, 75.3],
      [0.965633, -0.259909],
    ]
    const { drawing, own } = now('2')
    const { positions: p } = drawing.details.mesh!
    const first = load('2').details.mesh!.positions.length / 3
    const hanging = own!.materials.filter((name, i) => {
      if (!name) return false
      const [x, y, z] = [0, 1, 2].map((c) => p[3 * (first + i) + c])
      const t = (x - origin[0]) * along[0] + (z - origin[1]) * along[1]
      const u = (x - origin[0]) * along[1] - (z - origin[1]) * along[0]
      return t > 4.9 && t < 29 && Math.abs(Math.abs(u) - 6.27) < 0.12 && y > 6.1
    })
    expect(hanging).toEqual([])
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

it.each(['2', '3', '4'] as const)('leaves the buildings without Floor %s to the closed exterior', (floor) => {
  const from = { '2': 4.4, '3': 7.4, '4': 10.4 }[floor]
  const outside = outsideOf('main')
  const over = ({ details: { mesh } }: Drawing) => {
    const { positions: p, indices } = mesh!
    let count = 0
    for (let i = 0; i < indices.length; i += 3) {
      const at = [0, 1, 2].map((k) => 3 * indices[i + k])
      const [x, y, z] = [0, 1, 2].map((c) => (p[at[0] + c] + p[at[1] + c] + p[at[2] + c]) / 3)
      if (y > from && standsWhole(partAt(x, z), floor)) count++
    }
    return count
  }
  expect(over(withOutsideNow(load(floor), floor, exterior, outside, 'simple').drawing)).toBeGreaterThan(20)
  const { drawing } = withOutsideNow(load(floor), floor, exterior, outside, 'simple', true)
  // At most a corner of something that stands next to one.
  expect(over(drawing)).toBeLessThan(5)
  expect(drawing.indices).toBe(load(floor).indices)
})
