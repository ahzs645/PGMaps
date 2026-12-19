import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import type { Campus, Floor } from './campus'
import { mainFloorScene, storeyElevation, venueFrame } from './mapFloors'
import { findModelRooms, modelRooms } from './modelNumbers'
import visitor from './visitor.json'
import { floorPoint, readDetails, roomArea, roomAt, type RoomAreas } from './roomAreas'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[B1-4]-.*\.bin$/.test(name),
})
const frame = venueFrame('main', fitCampus(original))
const directory: Campus['directory'] = {
  count: 1,
  get: () => undefined,
  search: () => [],
  pick: (name, floor) =>
    name === '04-314' && floor === '3'
      ? { name, floor, key: 'prep', description: 'Lab Prep Room', local: [-38.544, -47.144] }
      : undefined,
}
const packet = JSON.parse(read('model-numbers.json').toString())
const numbers = modelRooms(packet, visitor.sha256, directory)
function load(floor: Floor) {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith('assets/' + floor + '-'))!]
  const details = readDetails(
    read('floor-details-' + floor + '.bin'),
    createHash('sha256').update(tile).digest('hex'),
    numbers.filter((r) => r.floor === floor),
  )
  return { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details }
}
function pick(rooms: RoomAreas, x: number, z: number) {
  const [u, v] = frame.put(x, z, 0)
  return roomAt(rooms, () => [u, v])
}

describe('room surfaces on the public floor drawings', () => {
  it('matches every cutaway to its exact tile and cuts only complete triangles', () => {
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const { details, indices } = load(floor)
      expect(details.overhead.every((i) => i % 3 === 0 && i >= 0 && i + 2 < indices.length)).toBe(true)
      expect(details.mesh?.common).toBeGreaterThan(0)
    }
    expect(() => readDetails(read('floor-details-B.bin'), 'other')).toThrow(/Rebuild/)
  })

  it('selects both sides of the Bookstore across the mesh seam and stops at the wall', () => {
    const { rooms } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(rooms, 13.5, 101)).toBe('07-240')
    expect(pick(rooms, 35, 95)).toBe('07-240')
    expect(pick(rooms, -2, 90)).toBe('07-238')
    expect(pick(rooms, 200, 200)).toBeUndefined()
  })

  it('recovers the prep room without assigning its destination to the lab next door', () => {
    const drawing = load('3')
    expect(drawing.labels.some(([id]) => id === '04-314')).toBe(false)
    const { rooms } = mainFloorScene('3', drawing, directory, frame, false)
    expect(pick(rooms, -45, -43)).toBe('04-318')
    expect(pick(rooms, -44.4, -52.4)).toBe('04-312')
    expect(pick(rooms, -37.5, -47.7)).toBe('04-314')
    expect(pick(rooms, -39.25, -46.65)).toBe('04-314')
    expect(pick(rooms, -38.8, -49.63)).toBe('04-313')
    expect(pick(rooms, -39.5, -49)).toBe('04-313')
  })

  it('keeps model-only locations separate from route destinations and honours reviewed aliases', () => {
    expect(() => modelRooms(packet, 'other', directory)).toThrow(/Recheck/)
    expect(findModelRooms(numbers, '04-108b')).toMatchObject([{ floor: '1', height: 2.025 }])
    expect(findModelRooms(numbers, '04313')).toMatchObject([{ floor: '3', number: '04-313' }])
    expect(findModelRooms(numbers, '04-314')).toEqual([])
    expect(findModelRooms(numbers, '03-1059')).toMatchObject([{ number: '03-1058' }])
    expect(findModelRooms(numbers, '08 319')).toMatchObject([{ number: '08-318' }])
    expect(findModelRooms(numbers, '07-400')).toEqual([])
    expect(findModelRooms(numbers, '08-342')).toEqual([])
  })

  it('places each recovered number once on its own floor and respects separate room surfaces', () => {
    const totals = { B: 2, '1': 164, '2': 117, '3': 53, '4': 35 }
    // Separate point targets on the shared floor tint must never shade the entire walkway.
    const pointOnly = { B: 0, '1': 9, '2': 21, '3': 6, '4': 2 }
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const drawing = load(floor)
      const { rooms, labels } = mainFloorScene(floor, drawing, directory, frame, false)
      const restored = labels.slice(drawing.labels.length)
      expect(restored).toHaveLength(totals[floor])
      expect(new Set(labels.map((l) => l.id)).size).toBe(labels.length)
      let points = 0
      for (const { id, at, rank } of restored) {
        expect(rank).toBe(id === '07-253' ? 'room' : 'number')
        const hit = roomAt(rooms, (h) => (h === at[2] ? [at[0], at[1]] : null))
        if (hit) expect(hit).toBe(id)
        else points++
      }
      expect(points).toBe(pointOnly[floor])
    }
  })

  it('picks each number on the shared Printing Office top and leaves the doors clear', () => {
    const { rooms, labels } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(labels.find((l) => l.id === '07-253')?.text).toContain('Printing Office')
    expect(pick(rooms, 41, 101)).toBe('07-252')
    expect(pick(rooms, 38, 103)).toBe('07-249')
    expect(pick(rooms, 31, 104)).toBe('07-253')
    expect(pick(rooms, 42.69, 103.04)).toBeUndefined()
    expect(pick(rooms, 28.19, 109.95)).toBeUndefined()
    for (const number of ['07-249', '07-252', '07-253']) {
      const surface = rooms.get(number)!
      expect(surface.height / frame.metre).toBeCloseTo(storeyElevation('1') + 1.6)
      expect(surface.rings).toEqual(rooms.get('07-253')!.rings)
    }
  })

  it('draws the six sloping theatre aisles only with steps and picks their flat replacements', () => {
    const scene = mainFloorScene('1', load('1'), directory, frame, false)
    const { indices, colours, plain } = scene
    const isRamp = (v: number) => colours[3 * v] === 211 && colours[3 * v + 1] === 214 && colours[3 * v + 2] === 212
    expect(indices.subarray(0, plain).some(isRamp)).toBe(false)
    expect(indices.subarray(plain).filter(isRamp)).toHaveLength(14 * 3)
    expect(pick(scene.rooms, -13.181, -1.269)).toBe('07-158')
    expect(pick(scene.rooms, -10.803, 7.062)).toBe('07-158')
    expect(pick(scene.rooms, -9.735, 10.729)).toBe('07-152')
    expect(pick(scene.rooms, -7.297, 19.07)).toBe('07-152')
    expect(pick(scene.rooms, -6.261, 22.742)).toBe('07-150')
    expect(pick(scene.rooms, -3.842, 31.07)).toBe('07-150')
  })

  it('keeps both destinations in a shared suite and the lower top of the lecture theatre', () => {
    const { rooms } = mainFloorScene('2', load('2'), directory, frame, false)
    expect(pick(rooms, 52.007, -74.681)).toBe('09-330')
    expect(pick(rooms, 77.032, -83.664)).toBe('09-340')
    expect(pick(rooms, -37.4, 132.5)).toBe('06-250A')
    const first = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(first.rooms, -6.6, 27.35)).toBe('07-150')
    expect(first.rooms.get('07-150')!.height / frame.metre).toBeCloseTo(storeyElevation('1') + 0.6)
  })

  it('keeps the deck depth pass and the optional 07 seating outside the always-visible floor', () => {
    const drawing = load('2')
    const scene = mainFloorScene('2', drawing, directory, frame, false)
    const mesh = drawing.details.mesh!
    expect(scene.depth).toBeGreaterThan(0)
    expect(scene.depth).toBeLessThan(mesh.common)
    expect(mesh.common).toBe(mesh.solidEnd)
    expect(scene.common).toBe(mesh.common + drawing.common)
    expect(scene.plain).toBe(mesh.common + drawing.solidEnd)
    const seating = scene.indices.subarray(mesh.common + drawing.indices.length)
    expect(seating.length).toBeGreaterThan(0)
    expect(seating.every((index, i) => index === mesh.indices[mesh.solidEnd + i] + drawing.positions.length / 3)).toBe(
      true,
    )
  })

  it('shows the 10 atrium guard and glass above Floor 3 and stair treads below the opening', () => {
    const { details } = load('3')
    const { positions, colors } = details.mesh!
    const heights = (colour: number, left: number, right: number, back: number, front: number) => {
      const found: number[] = []
      for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i],
          z = positions[i + 2]
        if (x < left || x > right || z < back || z > front) continue
        if (((colors[i] << 16) | (colors[i + 1] << 8) | colors[i + 2]) === colour) found.push(positions[i + 1])
      }
      return found
    }
    expect(Math.max(...heights(0x305465, 6, 18, -177, -170))).toBeCloseTo(8.5)
    expect(Math.max(...heights(0x8bbac7, 6, 18, -177, -170))).toBeCloseTo(8.01)
    const stairs = heights(0xbcd7d0, 19, 23, -196, -191)
    expect(Math.min(...stairs)).toBeCloseTo(4.4)
    expect(Math.max(...stairs)).toBeCloseTo(7.35)
    expect(details.overhead.length).toBeGreaterThan(0)
  })

  it('keeps holes open and intersects tilted views at the height of the visible top', () => {
    const square = [0, 0, 4000, 0, 4000, 4000, 0, 4000]
    const hole = [1000, 1000, 1000, 3000, 3000, 3000, 3000, 1000]
    const rooms = new Map([
      ['top', roomArea(frame, [square, hole], 3)],
      ['lower', roomArea(frame, [square], 1)],
    ])
    expect(pick(rooms, 2, 2)).toBe('lower')
    expect(pick(rooms, 3.5, 2)).toBe('top')
    const matrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0.5, 0, 1, 1, 0, 0, 0, 0, 1])
    expect(floorPoint(matrix, 0.25, 0.5, 0.5)).toEqual([0.25, 0])
    expect(floorPoint(matrix, 0.25, 0.5, 0)?.[1]).toBeCloseTo(2 / 3)
  })

  it('keeps the 08-239 threshold narrow and above the walking tint', () => {
    const drawing = load('2')
    const { positions, rooms } = mainFloorScene('2', drawing, directory, frame, false)
    expect(pick(rooms, 8.95, -75.94)).toBe('08-239')
    expect(pick(rooms, 7.15, -73.47)).toBe('08-242')
    const door = []
    for (let i = 0; i < drawing.positions.length; i += 3) {
      const p = drawing.positions
      if (
        drawing.colors[i] === 0x9e &&
        drawing.colors[i + 1] === 0xcb &&
        p[i] > 4.4 &&
        p[i] < 5.9 &&
        p[i + 2] > -78.5 &&
        p[i + 2] < -77 &&
        Math.abs(p[i + 1] - 0.025) < 0.001
      )
        door.push(positions.slice(i, i + 3))
    }
    expect(door).toHaveLength(4)
    const [a, ...others] = door
    const distances = others.map((b) => Math.hypot(b[0] - a[0], b[1] - a[1]) / frame.metre)
    expect(Math.min(...distances)).toBeCloseTo(0.16, 2)
    expect(a[2] / frame.metre - storeyElevation('2')).toBeCloseTo(0.043, 3)
  })
})
