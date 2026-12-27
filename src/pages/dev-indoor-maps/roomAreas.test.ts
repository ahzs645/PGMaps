import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import type { Campus, Floor } from './campus'
import { liftCar } from './liftCars'
import { mainFloorScene, storeyElevation, venueFrame } from './mapFloors'
import { lowerHalls, onCampus } from './lowerFloors'
import type { XY } from './walking'
import { exactModelNumber, findModelRooms, modelRooms, placeDescription } from './modelNumbers'
import { drawingColours } from './presentation'
import { selectedRoomLabel } from './roomLabels'
import { stepFronts } from './stepFronts'
import visitor from './visitor.json'
import { containsPoint, floorPoint, readDetails, roomArea, roomAt, type RoomAreas } from './roomAreas'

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

const hiddenRooms = { showRooms: false, framePassages: false }

describe('room surfaces on the public floor drawings', () => {
  it('matches every cutaway to its exact tile and cuts only complete triangles', () => {
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const { details, indices } = load(floor)
      expect(details.overhead.every((i) => i % 3 === 0 && i >= 0 && i + 2 < indices.length)).toBe(true)
      expect(details.mesh?.common).toBeGreaterThan(0)
    }
    expect(() => readDetails(read('floor-details-B.bin'), 'other')).toThrow(/Rebuild/)
  })

  it('names 07-239 under the outdoor stairs and picks it at its own floor', () => {
    const { rooms } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(numbers.filter((r) => r.number === '07-239')).toHaveLength(1)
    expect(rooms.get('07-239')?.unlisted).toBeUndefined()
    expect(pick(rooms, 24.9, 82.5)).toBe('07-239')
    // Neither the hall beside it nor the ground outside belongs to the room.
    expect(pick(rooms, 24.9, 87.5)).not.toBe('07-239')
    expect(pick(rooms, 26, 78)).not.toBe('07-239')
  })

  it('raises and selects the walled rooms that only the campus floor plan outlines', () => {
    const rooms: [Floor, string, number, number][] = [
      ['1', '04-108', -25.456, -22.025],
      ['1', '04-108B', -20.885, -21.73],
      ['1', '04-110', -18.612, -17.333],
      ['1', '04-111', -29.736, -20.304],
      ['1', '04-112', -31.068, -21.689],
      ['1', '10-1026', -19.676, -179.668],
      ['2', '05-219', 38.504, -11.391],
      ['2', '08-263', -12.339, -111.409],
      ['2', '10-2036', -19.718, -177.327],
      ['4', '03-3030', 59.156, 126.714],
    ]
    for (const floor of ['1', '2', '4'] as const) {
      const scene = mainFloorScene(floor, load(floor), directory, frame, false)
      for (const [, id, x, z] of rooms.filter(([f]) => f === floor)) expect(pick(scene.rooms, x, z), id).toBe(id)
    }
  })

  it('puts a number inside its own room where the drawing has it on a wall or in the hallway', () => {
    const { rooms, labels } = mainFloorScene('1', load('1'), directory, frame, false)
    const label = labels.find(({ id }) => id === '04-111')!
    expect(containsPoint(rooms.get('04-111')!.rings, label.at[0], label.at[1])).toBe(true)
    expect(
      Math.hypot(
        ...frame
          .put(-29.736, -20.304, 0)
          .slice(0, 2)
          .map((v, i) => v - label.at[i]),
      ),
    ).toBeLessThan(1.5 * frame.metre)
  })

  it('hides complete room thresholds on every floor while retaining wall doors and room picking', () => {
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const drawing = load(floor)
      const { roomDoors = [], overhead } = drawing.details
      const retired = new Set(overhead)
      const plates = new Set(roomDoors)
      expect(plates.size).toBeGreaterThan(0)
      expect(plates.size % 12).toBe(0)
      expect(
        roomDoors.every((i) => {
          const j = drawing.indices[i] * 3
          const colour = (drawing.colors[j] << 16) | (drawing.colors[j + 1] << 8) | drawing.colors[j + 2]
          return i % 3 === 0 && i < drawing.common && !retired.has(i) && (colour === 0x9ecbf1 || colour === 0x84abcb)
        }),
      ).toBe(true)
      const full = mainFloorScene(floor, drawing, directory, frame, false)
      const walls = mainFloorScene(floor, drawing, directory, frame, false, hiddenRooms)
      const hidden = plates.size * 3 + (drawing.details.roomSills?.length ?? 0)
      expect(full.common - walls.common).toBe(hidden)
      expect(full.plain - walls.plain).toBe(hidden)
      expect(full.indices.length - walls.indices.length).toBe(hidden)
      expect(walls.depth).toBe(full.depth)
      expect(walls.rooms).toEqual(full.rooms)
      expect(walls.labels).toEqual(full.labels)
      expect(
        walls.indices.some((index) => {
          const i = 3 * index
          return walls.colours[i] === 158 && walls.colours[i + 1] === 203 && walls.colours[i + 2] === 241
        }),
      ).toBe(true)
    }
  })

  it('exchanges only passage sills for framed panels in both theatre draws', () => {
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const drawing = load(floor)
      const { passageDoors: panels, roomDoors, mesh, overhead } = drawing.details
      const unavailable = new Set([...overhead, ...roomDoors!])
      const { indices, offsets } = panels!
      expect(offsets.length).toBeGreaterThan(0)
      expect(offsets.length % 12).toBe(0)
      expect(new Set(offsets).size).toBe(offsets.length)
      expect(offsets.every((i) => i % 3 === 0 && i < drawing.common && !unavailable.has(i))).toBe(true)
      expect(indices.length % 3).toBe(0)
      expect(indices.every((i) => i >= 0 && 3 * i < mesh!.positions.length)).toBe(true)
      const framed = mainFloorScene(floor, drawing, directory, frame, false, { showRooms: false, framePassages: true })
      const both = mainFloorScene(floor, drawing, directory, frame, false, { showRooms: true, framePassages: true })
      const flat = mainFloorScene(floor, drawing, directory, frame, false, hiddenRooms)
      expect(both.common - framed.common).toBe(roomDoors!.length * 3 + (drawing.details.roomSills?.length ?? 0))
      expect(framed.common - flat.common).toBe(indices.length - offsets.length * 3)
      expect(framed.depth).toBe(flat.depth)
      expect(framed.rooms).toEqual(flat.rooms)
      expect(framed.labels).toEqual(both.labels)
      expect(framed.indices.subarray(framed.common)).toEqual(flat.indices.subarray(flat.common))
      expect(framed.plain - framed.common).toBe(flat.plain - flat.common)
    }
  })

  it('keeps every new basement path on corridor paint or a passage threshold', () => {
    const { mesh, rooms, roomSills } = load('B').details
    const { indices, positions, colors, common } = mesh!
    expect(roomSills?.length).toBeGreaterThan(0)
    const walkable: XY[][] = []
    for (let i = 0; i < common; i += 3) {
      const first = 3 * indices[i]
      const colour = (colors[first] << 16) | (colors[first + 1] << 8) | colors[first + 2]
      if (colour !== 0xdcebf2 && colour !== 0x9ecbf1) continue
      walkable.push(
        [0, 1, 2].map((k) => {
          const j = 3 * indices[i + k]
          return [positions[j], positions[j + 2]]
        }),
      )
    }
    function contains([a, b, c]: XY[], [x, y]: XY) {
      // Each face is rounded to the nearest millimetre on export.
      const side = ([u, v]: XY, [p, q]: XY) => ((p - u) * (y - v) - (q - v) * (x - u)) / Math.hypot(p - u, q - v)
      const signs = [side(a, b), side(b, c), side(c, a)]
      return Math.min(...signs) >= -0.001 || Math.max(...signs) <= 0.001
    }
    for (const hall of lowerHalls) {
      for (const [id, [x, y, parent, label]] of Object.entries(hall.nodes)) {
        if (label) expect(rooms[id], id).toBeDefined()
        if (!parent) continue
        const [u, v] = hall.nodes[parent]
        const n = Math.ceil(Math.hypot(u - x, v - y) / 0.05)
        for (let i = 0; i <= n; i++) {
          const point = onCampus(hall, [x + ((u - x) * i) / n, y + ((v - y) * i) / n])
          if (!walkable.some((t) => contains(t, point)))
            throw Error(id + ' to ' + parent + ' leaves the floor at ' + point.join(', '))
        }
      }
    }
  })

  it('keeps the 07-116 corner selectable without picking it along the dividing wall', () => {
    const { rooms } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(rooms, 28.395, -3.655)).toBe('07-116')
    expect(pick(rooms, 28.53, -4.08)).toBe('07-115')
    expect(pick(rooms, 26.551, -3.209)).toBe('07-116')
    expect(pick(rooms, 29.357, -6)).not.toBe('07-116')
  })

  it('keeps all eight entrance picks and drops the inner frames only when joined', () => {
    const drawing = load('1')
    const panels = drawing.details.passageDoors!
    expect(panels.joinedEnd).toBeGreaterThan(0)
    expect(panels.joinedEnd).toBeLessThan(panels.indices.length)
    for (const mode of ['plan', 'separate', 'joined'] as const) {
      const scene = mainFloorScene(
        '1',
        drawing,
        directory,
        frame,
        false,
        { showRooms: false, framePassages: true },
        mode,
      )
      const flat = mainFloorScene('1', drawing, directory, frame, false, hiddenRooms, mode)
      const end = mode === 'joined' ? panels.joinedEnd! : panels.indices.length
      expect(scene.common - flat.common).toBe(end - panels.offsets.length * 3)
      expect(scene.indices.subarray(scene.common)).toEqual(flat.indices.subarray(flat.common))
      expect(pick(scene.rooms, 21.177, -55.987)).toBe('09-200-1')
      expect(pick(scene.rooms, 33.468, -59.544)).toBe('09-200-2')
      expect(pick(scene.rooms, 26.737, -57.932)).toBe('09-205')
      expect(pick(scene.rooms, 37.703, -84.553)).toBe('09-235-1')
      expect(pick(scene.rooms, 46.227, -87.868)).toBe('09-235-2')
      expect(pick(scene.rooms, 54.249, -80.194)).toBe('09-290-1')
      expect(pick(scene.rooms, 37.944, -75.448)).toBe('09-292-1')
      expect(pick(scene.rooms, 6.779, 90.786)).toBe('07-237')
      expect(pick(scene.rooms, -6.481, 45.247)).toBe('07-211')
    }
  })

  it('groups only verified vestibules while preserving separate entrance picks and the cached plan', () => {
    const drawing = load('1')
    const plan = mainFloorScene('1', drawing, directory, frame, false)
    const separate = mainFloorScene('1', drawing, directory, frame, false, undefined, 'separate')
    const joined = mainFloorScene('1', drawing, directory, frame, false, undefined, 'joined')
    const first = '09-235-1'
    const label = (scene: typeof plan) => scene.labels.find(({ id }) => id === first)!
    expect(label(separate).rank).toBe('number')
    expect(label(separate).at[2]).toBeCloseTo(separate.rooms.get(first)!.height, 13)
    expect(separate.rooms.get(first)!.height).toBeGreaterThan(plan.rooms.get(first)!.height)
    expect(separate.rooms.get(first)!.groupRings).toBeUndefined()
    const group = joined.rooms.get('09-235')!.groupRings
    expect(group).toHaveLength(3)
    for (const id of [first, '09-235-2']) {
      expect(joined.rooms.get(id)!.groupRings).toBe(group)
      expect(joined.rooms.get(id)!.height).toBe(joined.rooms.get('09-235')!.height)
    }
    expect(joined.rooms.get('09-236')!.groupRings).toBeUndefined()
    expect(joined.rooms.get('08-156')!.groupRings).toBeUndefined()
    expect(joined.labels.find(({ id }) => id === '08-156')!.text).toBe('Entrance / exit')
    for (const scene of [plan, separate, joined]) {
      expect(pick(scene.rooms, 37.748, -84.547)).toBe(first)
      expect(pick(scene.rooms, 46.197, -87.833)).toBe('09-235-2')
      expect(pick(scene.rooms, 41.868, -86.447)).toBe('09-236')
    }
    expect(drawing.details.rooms[first][0]).toBe(25)
    expect(mainFloorScene('1', drawing, directory, frame, false).rooms).toEqual(plan.rooms)
  })

  it('groups both 09 lab entrances and keeps shared circulation and approaches flat', () => {
    const first = mainFloorScene('1', load('1'), directory, frame, false, undefined, 'joined')
    const lab = first.rooms.get('09-292')!
    expect(lab.groupRings).toHaveLength(3)
    expect(first.rooms.get('09-290-1')!.groupRings).toBe(lab.groupRings)
    expect(first.rooms.get('09-290-1')!.height).toBe(lab.height)
    expect(first.rooms.get('04-102')!.groupRings).toBe(first.rooms.get('04-113')!.groupRings)
    expect(first.rooms.get('04-102')!.groupRings).toHaveLength(2)
    const drawing = load('2')
    const plan = mainFloorScene('2', drawing, directory, frame, false)
    const joined = mainFloorScene('2', drawing, directory, frame, false, undefined, 'joined')
    for (const [id, parent] of [
      ['04-245', '04-244'],
      ['06-201', '06-202'],
    ]) {
      const current = joined.rooms.get(id)!
      expect(current.height).toBe(plan.rooms.get(id)!.height)
      expect(current.groupRings).toHaveLength(2)
      expect(current.groupRings).toBe(joined.rooms.get(parent)!.groupRings)
    }
    for (const id of ['04-227', '06-207', '06-220', '10-2500']) {
      expect(joined.rooms.get(id)).toBeDefined()
      expect(joined.rooms.get(id)).toEqual(plan.rooms.get(id))
    }
  })

  it('adds vestibule triangles only to the shared pass, including in wall door mode', () => {
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const drawing = load(floor)
      const plan = mainFloorScene(floor, drawing, directory, frame, true, hiddenRooms)
      for (const mode of ['separate', 'joined'] as const) {
        const scene = mainFloorScene(floor, drawing, directory, frame, true, hiddenRooms, mode)
        // Only verified joins get a raised surface. A shared lobby or stair
        // stays at its original height even when its entrance is selectable.
        const entries = Object.entries(drawing.details.vestibules ?? {})
        const extra = entries.flatMap(([, entry]) =>
          mode === 'separate' ? entry.indices : (entry.joined?.indices ?? []),
        )
        for (const [id, entry] of entries) {
          if (mode === 'joined' && !entry.joined) expect(scene.rooms.get(id)!.height).toBe(plan.rooms.get(id)!.height)
        }
        expect(extra.length % 3).toBe(0)
        expect(entries.length > 0).toBe(floor !== 'B')
        expect(extra.length > 0).toBe(mode === 'separate' ? entries.length > 0 : entries.some(([, v]) => v.joined))
        const start = drawing.details.mesh?.common ?? 0
        expect([...scene.indices.subarray(start, start + extra.length)]).toEqual(
          extra.map((index) => index + drawing.positions.length / 3),
        )
        expect(extra.every((i) => i >= 0 && 3 * i < drawing.details.mesh!.positions.length)).toBe(true)
        expect(scene.common - plan.common).toBe(extra.length)
        expect(scene.plain - plan.plain).toBe(extra.length)
        expect(scene.indices.length - plan.indices.length).toBe(extra.length)
        expect(scene.depth).toBe(plan.depth)
      }
    }
  })

  it('selects both sides of the Bookstore across the mesh seam and stops at the wall', () => {
    const { rooms } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(rooms, 13.5, 101)).toBe('07-240')
    expect(pick(rooms, 35, 95)).toBe('07-240')
    expect(pick(rooms, -2, 90)).toBe('07-238')
    expect(pick(rooms, 200, 200)).toBeUndefined()
  })

  it('keeps the Rotunda name without a selectable Floor 1 hallway', () => {
    const { rooms, labels } = mainFloorScene('1', load('1'), directory, frame, false)
    const label = labels.find((item) => item.id === '04-124')!
    expect(label.at.slice(0, 2)).toEqual(frame.put(-23.76, -8.89, 0).slice(0, 2))
    expect(roomAt(rooms, () => [label.at[0], label.at[1]])).toBeUndefined()
    expect(rooms.has('04-124')).toBe(false)
    expect(pick(rooms, -24, -9)).toBeUndefined()
  })

  it('includes both former equipment cutouts inside 06-352 and stops at the wall', () => {
    const { rooms } = mainFloorScene('3', load('3'), directory, frame, false)
    expect(pick(rooms, -31, 134.2)).toBe('06-352')
    expect(pick(rooms, -27.8, 134.8)).toBe('06-352')
    expect(pick(rooms, -26, 134.8)).not.toBe('06-352')
  })

  it('ends 03-015 at the partition and keeps its label on the room', () => {
    const { rooms, labels } = mainFloorScene('1', load('1'), directory, frame, false)
    const label = labels.find((item) => item.id === '03-015')!
    expect(roomAt(rooms, () => [label.at[0], label.at[1]])).toBe('03-015')
    expect(pick(rooms, 39.7, 152.85)).toBe('03-015')
    expect(pick(rooms, 36.073, 148.787)).toBeUndefined()
  })

  it('keeps the exterior vestibules selectable and the 07-100 label out of the wall cavity', () => {
    const { rooms, labels } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(rooms, 34.176, -40.112)).toBeUndefined()
    expect(pick(rooms, 36.2, -37.45)).toBe('07-100')
    for (const id of ['07-100', '08-156']) {
      const label = labels.find((item) => item.id === id)!
      expect(label.text).toBe('Entrance / exit')
      expect(roomAt(rooms, () => [label.at[0], label.at[1]])).toBe(id)
    }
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

  it('says that directions lead to a bank of lockers only where they do', () => {
    const [bank] = findModelRooms(numbers, 'locker 701')
    expect(placeDescription(bank, true)).toBe('Building 07')
    expect(placeDescription(bank)).toBe('Building 07 · Directions unavailable.')
  })

  it('indexes each NUGSS locker once by its printed bank, without taking over room searches', () => {
    const banks = findModelRooms(numbers, 'lockers')
    expect(banks).toHaveLength(27)
    expect(banks.filter((r) => r.locker?.building === '05')).toHaveLength(24)
    for (let i = 1; i <= 848; i++) {
      const matches = findModelRooms(numbers, 'locker ' + i)
      expect(matches).toHaveLength(1)
      expect(matches[0].locker?.building).toBe(i <= 696 ? '05' : '07')
    }
    for (const term of ['locker #701', 'Lockers 697–754', '697-754']) {
      const [location] = findModelRooms(numbers, term)
      expect(location).toMatchObject({ number: 'Lockers 697–754', floor: '1', listed: false })
      expect(exactModelNumber(location, term)).toBe(true)
      expect(placeDescription(location)).toContain('Building 07')
    }
    for (const term of ['locker 0', 'locker 849', '701', '07-152', 'Lockers 697–755'])
      expect(findModelRooms(numbers, term).some((room) => room.locker)).toBe(false)
  })

  it('draws and picks all orange banks on Floor 1 at the same locations as search', () => {
    const scene = mainFloorScene('1', load('1'), directory, frame, false)
    const banks = findModelRooms(numbers, 'lockers')
    const top = parseInt(drawingColours.lockers.slice(1), 16)
    const { colours, indices } = scene
    let vertices = 0
    for (const index of indices.subarray(0, scene.common)) {
      const i = 3 * index
      if (((colours[i] << 16) | (colours[i + 1] << 8) | colours[i + 2]) === top) vertices++
    }
    expect(vertices).toBe(banks.length * 6)
    for (const { number, at, locker } of banks) {
      const area = scene.rooms.get(number)!
      expect(area.locker).toEqual(locker)
      expect(pick(scene.rooms, ...at)).toBe(number)
      const label = scene.labels.find((item) => item.id === number)
      expect(label).toMatchObject({ text: 'Lockers', rank: 'number' })
      expect(selectedRoomLabel(number, label)).toBe('Lockers')
      expect((area.height - area.bottom!) / frame.metre).toBeCloseTo(0.575)
    }
  })

  it('keeps stair wells out of surface and point picking, including model-only basement stairs', () => {
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const drawing = load(floor)
      const { rooms, labels } = mainFloorScene(floor, drawing, directory, frame, false)
      expect([...rooms.keys(), ...labels.map((l) => l.id)].filter((id) => id.includes('-S'))).toEqual([])
      if (floor === '1') {
        expect(pick(rooms, -14.202, 37.502)).toBeUndefined()
        expect(pick(rooms, 49.7, 22.5)).toBeUndefined()
        for (const id of ['05-142', '07-301'])
          expect(
            labels.some((l) => l.id === id),
            id,
          ).toBe(true)
        expect(rooms.has('07-301')).toBe(true)
      }
      if (floor === '2') expect(labels.some((l) => l.id === '06-201')).toBe(true)
    }
    expect(findModelRooms(numbers, '05-S001')).toEqual([])
  })

  it('places each recovered number once on its own floor and respects separate room surfaces', () => {
    const totals = { B: 61, '1': 166, '2': 117, '3': 53, '4': 35 }
    // Separate point targets on the shared floor tint must never shade the entire walkway.
    const pointOnly = { B: 0, '1': 4, '2': 11, '3': 1, '4': 2 }
    for (const floor of ['B', '1', '2', '3', '4'] as const) {
      const drawing = load(floor)
      const { rooms, labels } = mainFloorScene(floor, drawing, directory, frame, false)
      const original = new Set(drawing.labels.map(([id]) => id))
      const restored = labels.filter(({ id, caption }) => !caption && !original.has(id) && !rooms.get(id)?.locker)
      expect(restored).toHaveLength(totals[floor])
      expect(new Set(labels.map((l) => l.id)).size).toBe(labels.length)
      let points = 0
      for (const { id, at, rank } of restored) {
        expect(rank).toBe(id === '07-253' ? 'room' : id === '07-220' ? 'never' : 'number')
        const hit = roomAt(rooms, (h) => (h === at[2] ? [at[0], at[1]] : null))
        if (hit) expect(hit).toBe(id)
        else points++
      }
      expect(points).toBe(pointOnly[floor])
    }
  })

  it('keeps the McCaffray and Teaching Lab storage bays selectable inside their walls', () => {
    const { rooms } = mainFloorScene('2', load('2'), directory, frame, false)
    expect(pick(rooms, 49.176, 115.802)).toBe('03-1051E')
    expect(pick(rooms, -8.907, -80.053)).toBe('08-219')
    expect(pick(rooms, 49.984, 119.072)).toBe('03-1051F')
    expect(pick(rooms, 46.54, 119.323)).toBeUndefined()
  })

  it('selects the parent washroom through its internal doors and keeps the closed bay in 08 unassigned', () => {
    const { rooms } = mainFloorScene('4', load('4'), directory, frame, false)
    expect(pick(rooms, 0.699, -171.675)).toBe('10-4076')
    for (const [x, z] of [
      [-2.159, -161.541],
      [-2.817, -162.957],
      [-2.589, -163.762],
      [-2.342, -164.633],
    ])
      expect(pick(rooms, x, z)).toBe('10-4078')
    expect(pick(rooms, 24.574, -161.706)).toBe('10-4594')
    expect(pick(rooms, 24.77, -164.79)).toBe('10-4594')
    expect(pick(rooms, 1.321, -79.635)).toBe('08-425')
    expect(pick(rooms, 6.273, -81.071)).toBe('08-426')
    expect(pick(rooms, 8.069, -81.807)).toBe('08-427')
    expect(pick(rooms, 3.737, -80.299)).toBeUndefined()
  })

  it('distinguishes the three suite numbers without changing the public office or its divider', () => {
    const { rooms } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(rooms, -19.78, -153.51)).toBe('10-1040')
    expect(pick(rooms, -25.08, -156.73)).toBe('10-1042')
    expect(pick(rooms, -24.74, -151.79)).toBe('10-1046')
    expect(pick(rooms, -22.25, -156.33)).toBeUndefined()
    for (const id of ['10-1042', '10-1046']) {
      expect(findModelRooms(numbers, id)).toMatchObject([{ floor: '1', number: id, listed: false }])
      expect(rooms.get(id)?.rings).toEqual(rooms.get('10-1040')!.rings)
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

  it('keeps both destinations in a shared suite and unifies the theatre entrances', () => {
    const { rooms } = mainFloorScene('2', load('2'), directory, frame, false)
    expect(pick(rooms, 52.007, -74.681)).toBe('09-330')
    expect(pick(rooms, 77.032, -83.664)).toBe('09-340')
    expect(pick(rooms, -37.4, 132.5)).toBe('06-250A')
    const first = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(first.rooms, -6.6, 27.35)).toBe('07-150')
    for (const [id, x, z] of [
      ['07-150', -1.127, 25.312],
      ['07-152', -4.395, 13.65],
      ['07-158', -7.895, 1.738],
    ] as const) {
      expect(pick(first.rooms, x, z)).toBe(id)
      expect(first.rooms.get(id)!.height / frame.metre).toBeCloseTo(storeyElevation('1') + 1.6)
      expect(first.labels.filter((label) => label.id === id)).toHaveLength(1)
    }
    expect(pick(first.rooms, -9.85, 15.291)).toBe('07-152')
    expect(pick(first.rooms, -2.758, 10.813)).toBe('07-155')
    expect(pick(first.rooms, -11.578, 9.292)).toBe('07-156')
  })

  it('selects both arms of the Library project room without crossing its partitions', () => {
    const { rooms } = mainFloorScene('1', load('1'), directory, frame, false)
    expect(pick(rooms, 34.8, 16.03)).toBe('05-135C')
    expect(pick(rooms, 37.3, 12.4)).toBe('05-135C')
    expect(pick(rooms, 34.2, 12.17)).toBe('05-135A')
    expect(pick(rooms, 36.18, 8.97)).toBe('05-135B')
    expect(pick(rooms, 29.62, 16.66)).toBe('05-116')
    expect(pick(rooms, 39.26, 13.38)).not.toBe('05-135C')
    // A round column stood against this wall. Its place now belongs to the room.
    expect(pick(rooms, 34.68, 19.54)).toBe('05-135C')
  })

  it('names the two upper theatre entrances without creating destinations on the gallery', () => {
    const scene = mainFloorScene('2', load('2'), directory, frame, false)
    const captions = scene.labels.filter((label) => label.caption)
    expect(captions.map(({ text }) => text)).toEqual([
      '07-276\nUpper entry',
      '07-212\nUpper entrances',
      '07-238\nUpper entrances',
    ])
    for (const label of captions) expect(scene.rooms.has(label.id)).toBe(false)
  })

  it('marks the 07-224 bay and its upper Agora entry as unverified', () => {
    const first = mainFloorScene('1', load('1'), directory, frame, false)
    const lift = first.lifts.find(({ name }) => name === 'Lift 07-224')
    expect(lift?.uncertain).toBe(true)
    // In the middle of the car, within half a metre of where the badge was placed by hand.
    const [x, z] = liftCar('Lift 07-224', '1')!.car.at
    expect(Math.hypot(x + 15.404, z - 77.54)).toBeLessThan(0.5)
    expect(lift?.at).toEqual(frame.put(x, z, storeyElevation('1') + 1.068))
    const upper = mainFloorScene('2', load('2'), directory, frame, false).lifts.find((v) => v.name === lift?.name)
    expect(upper?.uncertain).toBe(true)
    expect(upper?.at).toEqual(frame.put(x, z, storeyElevation('2') + 0.068))
    for (const other of ['B', '3', '4'] as const) {
      expect(mainFloorScene(other, load(other), directory, frame, false).lifts.some((v) => v.name === lift?.name)).toBe(
        false,
      )
    }
  })

  it('keeps the deck depth pass and the optional 07 seating outside the always-visible floor', () => {
    const drawing = load('2')
    const scene = mainFloorScene('2', drawing, directory, frame, false)
    const mesh = drawing.details.mesh!
    expect(scene.depth).toBeGreaterThan(0)
    expect(scene.depth).toBeLessThan(mesh.common)
    const caps = mesh.indices.subarray(mesh.common, mesh.solidEnd)
    expect(caps.length).toBeGreaterThan(0)
    expect(caps.every((index) => mesh.positions[index * 3 + 1] === 3)).toBe(true)
    // The theatre's steps leave out what nobody can see between and under them.
    const hidden = [...new Set([...drawing.details.overhead, ...stepFronts(drawing).unseen])]
    const retained = (end: number) =>
      end -
      3 * hidden.filter((i) => i < end).length +
      (drawing.details.roomSills?.length ?? 0) +
      // Two triangles for the floor of each lift's car.
      6 * scene.lifts.length
    expect(scene.common).toBe(mesh.common + retained(drawing.common))
    expect(scene.plain).toBe(mesh.solidEnd + retained(drawing.solidEnd))
    const flat = scene.indices.subarray(scene.plain - caps.length, scene.plain)
    expect(flat.every((index, i) => index === caps[i] + drawing.positions.length / 3)).toBe(true)
    const seating = scene.indices.subarray(mesh.solidEnd + retained(drawing.indices.length))
    expect(seating.length).toBe(mesh.indices.length - mesh.solidEnd)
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
    // The bridge frame clears the 610 mm wall cut by 12 mm (floor_details.py).
    const frameTop = 7.4 + 0.622
    expect(Math.max(...heights(0x8bbac7, 6, 18, -177, -170))).toBeCloseTo(frameTop, 3)
    expect(Math.max(...heights(0x557e8c, 6, 18, -177, -170))).toBeCloseTo(frameTop, 3)
    const stairs = heights(0xbcd7d0, 19, 23, -196, -191)
    expect(Math.min(...stairs)).toBeCloseTo(4.4)
    expect(Math.max(...stairs)).toBeCloseTo(7.35)
    expect(details.overhead.length).toBeGreaterThan(0)
  })

  it('picks the visible top and side of 06-397 as one room without a lower target', () => {
    const { rooms } = mainFloorScene('3', load('3'), directory, frame, false)
    const { height, bottom } = rooms.get('06-397')!
    const upper = frame.put(-35.7, 119, 0)
    const lower = frame.put(-36.24, 119, 0)
    expect(pick(rooms, -38.59, 118.006)).toBe('06-397')
    expect(roomAt(rooms, (h) => (h === bottom ? [lower[0], lower[1]] : null))).toBeUndefined()
    expect(
      roomAt(rooms, (h) => {
        if (h === height) return [upper[0], upper[1]]
        if (h === bottom) return [lower[0], lower[1]]
        return null
      }),
    ).toBe('06-397')
    expect(pick(rooms, -35.7, 119)).not.toBe('06-397')
    expect(pick(rooms, -41.337, 121.049)).toBe('06-394')
  })

  it('resolves a side hit in front of a lower room and leaves open holes alone', () => {
    const square = [0, 0, 4000, 0, 4000, 4000, 0, 4000]
    const hole = [1000, 1000, 1000, 3000, 3000, 3000, 3000, 1000]
    const rooms = new Map([
      ['floor', roomArea(frame, [square], 1)],
      ['raised', roomArea(frame, [square, hole], 1.6, 0.6)],
    ])
    const ray = (h: number): [number, number] => {
      const [x, z] = frame.put(0.8 + (h / frame.metre - 1), 2, 0)
      return [x, z]
    }
    expect(roomAt(rooms, ray)).toBe('raised')
    expect(pick(rooms, 2, 2)).toBe('floor')
    rooms.set('nearer', roomArea(frame, [square], 1.45))
    expect(roomAt(rooms, ray)).toBe('nearer')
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

  it('trims the recess depth on both faces of deep doors, across the path at 08-247', () => {
    for (const floor of ['2', '3', '4'] as const) {
      const drawing = load(floor)
      const { positions } = mainFloorScene(floor, drawing, directory, frame, false)
      const offsets = drawing.details.deepThresholds!
      expect(offsets).toHaveLength(floor === '4' ? 12 : 8)
      for (const offset of offsets) {
        const [a, b, d] = [0, 1, 4].map((i) => drawing.indices[offset + i] * 3)
        const original = (i: number) =>
          Math.hypot(drawing.positions[i] - drawing.positions[a], drawing.positions[i + 2] - drawing.positions[a + 2])
        const rendered = (i: number) => Math.hypot(positions[i] - positions[a], positions[i + 1] - positions[a + 1])
        const [span, recess] = original(b) < original(d) ? [b, d] : [d, b]
        expect(rendered(span) / frame.metre).toBeCloseTo(original(span), 2)
        expect(rendered(recess) / frame.metre).toBeCloseTo(0.16, 2)
      }
    }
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
