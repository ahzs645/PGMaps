import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { buildingParts, inParts, partAt, plainSlab, standingWhole, standsWhole } from './buildingParts'
import type { Campus, Floor } from './campus'
import ground from './campus-ground.json'
import labSlab from './lab-slab.json'
import { exteriorCut, shellVertices, venueFrame } from './mapFloors'
import { modelRooms } from './modelNumbers'
import visitor from './visitor.json'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }
const rooms = modelRooms(JSON.parse(read('model-numbers.json').toString()), visitor.sha256, directory)
const frame = venueFrame('main', fitCampus(original))
const shell = decodeOpenIndoorDrawing(gunzipSync(read('campus-exterior.bin')))
const vertices = shellVertices(shell, frame, false)
const floors: Floor[] = ['B', '1', '2', '3', '4']
const named = (id: string) => buildingParts.findIndex((part) => part.id === id)
const whole = (floor: Floor) => buildingParts.filter((_, i) => standsWhole(i, floor)).map(({ id }) => id)

/** The whole surface, in square metres. */
function surface(of: Float32Array, wanted: (corner: number) => boolean = () => true) {
  let sum = 0
  for (let i = 0; i < of.length; i += 18) {
    if (!wanted(i / 6)) continue
    const [e, f] = [6, 12].map((k) => [0, 1, 2].map((c) => (of[i + k + c] - of[i + c]) / frame.metre))
    sum += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2
  }
  return sum
}

describe('the parts of the buildings', () => {
  it.each(floors)('opens every part with a room on Floor %s', (floor) => {
    const here = rooms.filter((room) => room.floor === floor)
    expect(here.length).toBeGreaterThan(5)
    const covered = here.filter(({ at: [x, z] }) => standsWhole(partAt(x, z), floor))
    expect(covered.map(({ number }) => number)).toEqual([])
  })

  it('leaves the rest standing, on the lowest floors too', () => {
    expect(whole('B')).toEqual(['08-10', '04-08', '07-agora', '07-dining', '06-north', '06', '08', '04', '03', '07'])
    expect(whole('1')).toEqual(['06'])
    expect(whole('2')).toEqual(['07-dining'])
    expect(whole('3')).toEqual(['08-10', '07-agora', '07-dining', '05-low', '09', '07'])
    expect(whole('4')).toEqual([
      '08-10',
      '04-08',
      '07-agora',
      '07-dining',
      '05-low',
      '05-east',
      '06-north',
      '06',
      '09',
      '07',
    ])
  })

  it('has all the areas convex', () => {
    for (const { id, areas } of buildingParts)
      for (const area of areas) {
        const turns = area.map(([ax, az], i) => {
          const [bx, bz] = area[(i + 1) % area.length]
          const [cx, cz] = area[(i + 2) % area.length]
          return Math.sign((bx - ax) * (cz - bz) - (bz - az) * (cx - bx))
        })
        expect(new Set(turns).size, id).toBe(1)
      }
  })
})

describe('the closed buildings by parts', () => {
  const foot = ground.floor1 - 4
  const pattern = new Float32Array(vertices.length / 2).map((_, i) => i % 7)
  const parts = inParts(vertices, frame, foot, [0, shell.common, shell.common + 300], pattern)

  it('keeps every wall and roof', () => {
    expect(parts.extra).toHaveLength(parts.vertices.length / 2)
    expect(parts.groups).toHaveLength(parts.vertices.length / 6)
    const before = surface(vertices)
    expect(surface(parts.vertices, (i) => parts.groups[i] < parts.ends)).toBeCloseTo(before, -1)
    // Few triangles reach from one building into the next.
    expect(parts.vertices.length / vertices.length).toBeLessThan(1.1)
    // One bit each: the 33rd would open and close with the first.
    expect(Math.max(...new Set(parts.groups))).toBeLessThan(32)
  })

  it('keeps track of where the lists end', () => {
    const [first, common, rooted] = parts.marks
    expect(first).toBe(0)
    // The same triangle, or its first piece, starts there.
    for (const [mark, was] of [
      [common, shell.common],
      [rooted, shell.common + 300],
    ])
      if (was < vertices.length / 6)
        expect([...parts.vertices.subarray(6 * mark + 3, 6 * mark + 6)]).toEqual([
          ...vertices.subarray(6 * was + 3, 6 * was + 6),
        ])
    // The closed sides go into the ground, so they come before what is drawn over it.
    parts.groups.forEach((group, i) => {
      if (group >= parts.ends && i >= common) throw Error(`A closed side is drawn over the ground, at ${i}`)
    })
  })

  it('has nothing over the rooms that are open', () => {
    for (const floor of floors) {
      const standing = standingWhole(parts, floor, exteriorCut(floor)! * frame.metre)
      expect(standing.length).toBeGreaterThan(0)
      const over = rooms
        .filter((room) => room.floor === floor)
        .filter(({ at }) => {
          const [x, y] = frame.put(at[0], at[1], 0)
          for (let i = 0; i < standing.length; i += 18) {
            const side = (a: number, b: number) =>
              (standing[i + b] - standing[i + a]) * (y - standing[i + a + 1]) -
              (standing[i + b + 1] - standing[i + a + 1]) * (x - standing[i + a])
            const signs = [side(0, 6), side(6, 12), side(12, 0)]
            if (signs.every((s) => s > 0) || signs.every((s) => s < 0)) return true
          }
          return false
        })
      expect(over.map(({ number }) => number)).toEqual([])
    }
  })

  it('closes a building where the next one is open', () => {
    // A roof over the border between the Agora's halls and the Library.
    const corners = [
      [30, -20],
      [45, -20],
      [40, -5],
    ]
    const roof = new Float32Array(corners.flatMap(([x, z]) => [...frame.put(x, z, 770), 1, 1, 1]))
    const cut = inParts(roof, frame, 755, [0])
    const sides = [...cut.groups].filter((group) => group >= cut.ends)
    expect(sides).toHaveLength(6)
    const shown = (floor: Floor) => (cut.whole(floor) >>> sides[0]) & 1
    expect(shown('B')).toBe(1)
    expect(shown('1')).toBe(0)
    expect(shown('4')).toBe(1)
    const heights = [...cut.groups].flatMap((group, i) =>
      group === sides[0] ? [Math.round(cut.vertices[6 * i + 2] / frame.metre)] : [],
    )
    expect(new Set(heights)).toEqual(new Set([755, 770]))
    expect(new Set([...cut.groups].filter((group) => group < cut.ends))).toEqual(new Set([named('05'), named('07')]))
  })
})

it('has a floor round the basement, only in the buildings that are open to it', () => {
  const slab = plainSlab(frame, false, 760.9)
  expect(surface(slab)).toBeGreaterThan(7000)
  const [ox, oy] = frame.put(0, 0, 0)
  const [ax, ay] = frame.put(1, 0, 0)
  const [ux, uy] = [ax - ox, ay - oy]
  const size = ux * ux + uy * uy
  for (let i = 0; i < slab.length; i += 18) {
    const mid = [0, 1].map((k) => (slab[i + k] + slab[i + 6 + k] + slab[i + 12 + k]) / 3)
    const [x, y] = [mid[0] - ox, mid[1] - oy]
    // The plan's axes are at right angles, and north is up the other way.
    const at = [(x * ux + y * uy) / size, (y * ux - x * uy) / size]
    expect(standsWhole(partAt(at[0], at[1]), 'B')).toBe(false)
  }
})

it('has the lower floor of Building 11 wherever its upper level does not reach', () => {
  // Corners of the outline of Level 1, in millimetres.
  const [{ rings }] = JSON.parse(read('facility-cells.json').toString())['11-1'].floor as { rings: number[][] }[]
  let whole = 0
  const [outline] = rings
  for (let i = 0; i < outline.length; i += 2) {
    const [x, z, u, v] = [0, 1, 2, 3].map((k) => outline[(i + k) % outline.length] / 1000)
    whole += (x * v - u * z) / 2
  }
  const covered = surface(plainSlab(frame, false, 0, labSlab))
  expect(covered).toBeLessThan(Math.abs(whole))
  expect(covered).toBeGreaterThan(0.98 * Math.abs(whole))
})
