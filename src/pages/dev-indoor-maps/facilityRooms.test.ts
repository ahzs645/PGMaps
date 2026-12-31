import { readFileSync } from 'node:fs'
import booleanIntersects from '@turf/boolean-intersects'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { destinations, entranceKey, facilityJourney, type FacilityLevel } from './facilityRoutes'
import { facilityLegend, facilityUses } from './facilityPalette'
import { exteriorWalls, facilityFloorScene, storeyElevation, venueFrame, venueOf } from './mapFloors'
import { roomAt } from './roomAreas'
import { journeyFloors } from './tripShape'
import type { XY } from './walking'
import { readFacilityFloors, type FacilityPlans } from './visitorFloors'

const read = (file: string) => JSON.parse(readFileSync(new URL('./' + file, import.meta.url), 'utf8'))
const plans: FacilityPlans = read('facility-cells.json')
const levels = Object.keys(plans) as FacilityLevel[]
const floors = readFacilityFloors(plans).buildings.flatMap((b) => b.floors)
function cut(level: FacilityLevel) {
  const floor = floors.find((f) => f.id === level)!
  const frame = venueFrame(venueOf(level), fitCampus(original))
  const scene = facilityFloorScene(level, floor, frame, false)
  function pick(x: number, z: number) {
    const [u, v] = frame.put(x, z, 0)
    return roomAt(scene.rooms, () => [u, v])
  }
  return { scene, floor, pick }
}

// Include trips between destinations. Entrance walks alone miss the
// north and west stairs, the court landings and several cross aisles.
function* facilityWalks() {
  for (const code of ['14', '11'] as const) {
    const stops = [
      { id: entranceKey(code), level: code === '14' ? '14-2' : '11-1' },
      ...destinations.filter((d) => d.level.startsWith(code)),
    ]
    for (const from of stops) {
      for (const to of stops) {
        if (from.id === to.id) continue
        const route = (profile: 'walk' | 'nosteps' | 'strict') => facilityJourney(code, from.id, to.id, profile, false)
        expect(() => route('strict')).toThrow(/verified/)
        for (const profile of ['walk', 'nosteps'] as const) {
          if (code === '11' && profile === 'nosteps' && from.level !== to.level) {
            expect(() => route(profile)).toThrow(/stair-free/)
            continue
          }
          const trip = route(profile)
          expect(trip.steps[0].facility.level).toBe(from.level)
          expect(trip.steps.at(-1)!.facility.level).toBe(to.level)
          if (profile === 'nosteps')
            expect(trip.steps.every(({ facility }) => !facility.transfer || facility.transfer.startsWith('lift'))).toBe(
              true,
            )
          for (const { facility } of trip.steps) {
            yield facility
            if (facility.arrival) yield facility.arrival
          }
        }
      }
    }
  }
}

function checkSegment(level: FacilityLevel, a: XY, b: XY) {
  const { strokes, cells } = floors.find((f) => f.id === level)!
  const line = { type: 'LineString' as const, coordinates: [a, b] }
  for (let i = 0; i < strokes.length; i += 6) {
    const [x, , z, u, , v] = strokes.slice(i, i + 6)
    if (
      booleanIntersects(line, {
        type: 'LineString',
        coordinates: [
          [x, z],
          [u, v],
        ],
      })
    )
      throw Error(`${level} walk ${a} to ${b} crosses a wall at ${x},${z}`)
  }
  for (const cell of cells!) {
    // Open court floors and the Upper training deck carry the walks.
    if (['field', 'gym', 'track', 'walkway'].includes(cell.use) || (level === '14-3' && cell.use === 'fitness'))
      continue
    const coordinates = cell.rings.map((r) => {
      const loop = Array.from({ length: r.length / 2 }, (_, i) => [r[2 * i] / 1000, r[2 * i + 1] / 1000])
      return [...loop, loop[0]]
    })
    if (booleanIntersects(line, { type: 'Polygon', coordinates }))
      throw Error(`${level} walk ${a} to ${b} enters ${cell.number ?? cell.use}`)
  }
}

describe('CAD room cutaways', () => {
  it('keeps passage doors when hiding room sills and leaves every pick intact', () => {
    for (const id of levels) {
      const { scene, floor } = cut(id)
      const frame = scene.frame
      const rooms = floor.roomDoors!
      const count = floor.doors.length / 18
      expect(rooms.length).toBeLessThan(count)
      expect(new Set(rooms).size).toBe(rooms.length)
      expect(rooms.every((i) => i >= 0 && i < count)).toBe(true)
      if (id !== '14-3') expect(rooms.length).toBeGreaterThan(0)
      const flat = facilityFloorScene(id, floor, frame, false, { showRooms: false, framePassages: false })
      const framed = facilityFloorScene(id, floor, frame, false, { showRooms: false, framePassages: true })
      expect(scene.common - flat.common).toBe(rooms.length * 6)
      expect(framed.common - flat.common).toBe((count - rooms.length) * 24)
      expect(framed.colours.length).toBe(framed.positions.length)
      expect(framed.rooms).toEqual(scene.rooms)
      expect(framed.labels).toEqual(scene.labels)
    }
  })

  it('keeps all visible tops pickable at their own height and every tint in the legend', () => {
    for (const id of levels) {
      const { scene, floor, pick } = cut(id)
      expect(scene.colours.length).toBe(scene.positions.length)
      expect(scene.positions.every(Number.isFinite)).toBe(true)
      expect(scene.rooms.size).toBe(floor.cells!.length)
      const colours = floor.cells!.flatMap(({ use }) => (use === 'walkway' ? [] : [facilityUses[use][0]]))
      expect(new Set(facilityLegend(id, false).map((e) => e.colour))).toEqual(new Set(colours))
      for (const cell of floor.cells!) {
        const key = pick(...cell.at)!
        const area = scene.rooms.get(key)!
        const flat = id === '14-3' || (id === '14-1' && cell.use !== 'change')
        expect(area.height / scene.frame.metre - storeyElevation(id)).toBeCloseTo(flat ? 0.015 : 0.6, 4)
        if (flat) expect(area.bottom).toBeUndefined()
        else expect(area.bottom! / scene.frame.metre).toBeCloseTo(storeyElevation(id), 4)
        if (cell.number) {
          expect(key).toBe(cell.number)
          expect(scene.labels.find((l) => l.id === key)?.at).toEqual(area.anchor)
        } else expect(area.unlisted).toBeTruthy()
        expect(cell.faces.length % 3).toBe(0)
        expect(cell.faces.every((i) => i >= 0 && i < cell.rings.flat().length / 2)).toBe(true)
      }
    }
  })

  it('separates the four greenhouse bays, work area, service rooms and washroom from the aisles', () => {
    const { scene, pick } = cut('11-1')
    expect(scene.rooms.size).toBe(23)
    const bays = [-10, 0, 7, 17].map((z) => pick(-12, z))
    expect(new Set(bays).size).toBe(4)
    for (const id of bays) expect(scene.rooms.get(id!)?.unlisted).toBe('Lab')
    expect(pick(5, -3.4)).toBe('11-110')
    expect(pick(-3, 6)).not.toEqual(pick(5, 6))
    // The storage finish stops beyond both openings, leaving the full
    // width of the cross corridor and the opposite return available.
    for (const x of [-3.8, -2, -0.1]) {
      expect(pick(x, 10.22)).toBeUndefined()
      expect(pick(x, 10.26)).toBe(pick(-2, 12))
    }
    expect(pick(0.21, 9.55)).toBeUndefined()
    expect(pick(0.25, 9.55)).toBe(pick(6, 13))
    for (const [x, z] of [
      [-5, 8],
      [4.2, -5.6],
      [0.6, -12],
      [-3.8, -15.6],
      [0.5, -15.9],
      [4.2, -5.1],
    ])
      expect(pick(x, z)).toBeUndefined()
  })

  it('leaves the stair and the upper corridor free, including all six arrival points', () => {
    const { floor, scene, pick } = cut('11-2')
    expect(scene.rooms.size).toBe(6)
    for (const room of floor.rooms) expect(pick(...room.at), room.number).toBeUndefined()
    expect(pick(-3.8, -15.6)).toBeUndefined()
    expect(pick(-3.6, -12.1)).toBe('11-207')
    expect(pick(-2, -9)).toBe('11-206')
    expect(pick(-0.5, -8)).toBe('11-205')
    for (const [i, z] of [-16, -12, -8].entries()) expect(pick(4.8, z)).toBe('11-' + (202 + i))
  })

  it('returns the upper lobby edge below the lowest visible stair, including the narrow centre post', () => {
    const { scene } = cut('14-3')
    const emptyShell = {
      positions: new Float32Array(),
      indices: new Uint32Array(),
      colors: new Uint8Array(),
      labels: [],
    }
    const guard = exteriorWalls(emptyShell, scene.frame, '14-3', scene)
    const edge = (x: number, z: number) => {
      const [u, v] = scene.frame.put(x, z, 0)
      const heights = []
      for (let i = 0; i < guard.length; i += 3) {
        if (Math.hypot(u - guard[i], v - guard[i + 1]) < 0.001 * scene.frame.metre)
          heights.push(guard[i + 2] / scene.frame.metre)
      }
      return heights
    }
    // The 200 mm gap between the two returns was visible from the side.
    const { walls } = floors.find((f) => f.id === '14-3')!
    const near = new Set<string>()
    for (let i = 0; i < walls.length; i += 3)
      if (Math.abs(walls[i] - 0.37) < 0.15 && Math.abs(walls[i + 2] - 42.2) < 0.1)
        near.add(walls[i] + ' ' + walls[i + 2])
    expect(near.size).toBeGreaterThan(1)
    for (const corner of near) {
      const [x, z] = corner.split(' ').map(Number)
      const heights = edge(x, z)
      expect(Math.min(...heights)).toBeLessThanOrEqual(storeyElevation('14-2'))
      expect(Math.max(...heights)).toBeCloseTo(storeyElevation('14-3'))
    }
  })

  it('keeps exposed flights thin and closes the sides of every descent', () => {
    for (const { steps } of Object.values(plans)) {
      for (const [lo, hi] of steps.sides) {
        expect(hi).toBeGreaterThan(lo)
        if (hi > 0) expect(hi - lo).toBeLessThanOrEqual(steps.thickness)
      }
      expect(steps.tops.some(([height]) => height !== 0)).toBe(true)
    }
  })

  it('draws both flights and a turning landing in each Lower stair bay', () => {
    const { floor, scene, pick } = cut('14-1')
    for (const [start, end] of [
      [-72, -69],
      [44.4, 47.2],
    ]) {
      const heights = new Set<number>()
      for (let i = 0; i < floor.treads.length; i += 6) {
        const [x, y, z] = floor.treads.slice(i, i + 3)
        if (x > start && x < end && z >= 5.4 && z <= 8.6) heights.add(Math.round(y * 1000 - 5) / 1000)
      }
      expect(heights.size).toBe(20)
      expect(heights.has(2.667)).toBe(true)
      expect(heights.has(5.333)).toBe(true)
      expect(pick((start + end) / 2, 9)).toBeUndefined()
    }
    const top = (storeyElevation('14-1') + 5.333) * scene.frame.metre
    expect(scene.positions.some((v, i) => i % 3 === 2 && Math.abs(v - top) < 0.001 * scene.frame.metre)).toBe(true)
  })

  it('separates the courts and the two halls without claiming their common walkways', () => {
    const lower = cut('14-1')
    expect(lower.pick(-19, 8)).toBe('14-104')
    expect(lower.pick(24, 6)).toBe('14-102')
    expect(lower.pick(2.2, 19.8)).toBeUndefined()
    const main = cut('14-2')
    expect(main.pick(5.3, 8)).toBe('14-270')
    expect(main.pick(-4, 7)).toBe('14-268')
    expect(main.pick(3.8, 1.3)).toBeUndefined()
    // From the viewing aisle a tilted ray misses the top but hits the court's near face.
    const { rooms, frame } = main.scene
    const top = rooms.get('14-268')!.height
    const hit = roomAt(rooms, (height) => {
      const [x, y] = frame.put(-2.7, height === top ? 1.3 : 2, 0)
      return [x, y]
    })
    expect(hit).toBe('14-268')
    expect(lower.pick(2.2, 4.5)).toBeUndefined()
    for (const x of [-3, 6.5]) {
      const bays = [27.6, 16, 9, -0.3, -12.9, -20].map((z) => lower.pick(x, z))
      expect(new Set(bays).size).toBe(6)
      for (const key of bays) expect(lower.scene.rooms.get(key!)?.unlisted).toBe('Change room')
    }
  })

  it('distinguishes the main fitness areas, clinic, offices and washrooms from their approaches', () => {
    const { pick, scene } = cut('14-2')
    expect(pick(9, 60)).toBe('14-STUDIO')
    expect(pick(15, 42)).toBe('14-CIRCUIT')
    expect(pick(0, 25)).toBe('14-WEIGHTS')
    expect(pick(33, 65)).toBe('14-PHYSIO')
    expect(pick(-4.8, -12.5)).toBe('14-WC-WEST')
    expect(pick(5.5, -12.5)).toBe('14-WC-EAST')
    expect(pick(1.33, 47.62)).toBe('14-206')
    expect(pick(-1.7, 53.5)).toBe('14-206')
    const offices = [pick(-1.44, 46.57), pick(-2.4, 50.3), pick(-0.7, 43.2)]
    expect(new Set(offices).size).toBe(3)
    for (const id of offices) expect(scene.rooms.get(id!)?.unlisted).toBe('Office')
    expect(pick(...destinations.find((d) => d.id === '14-206')!.at)).toBeUndefined()
    for (const [x, z] of [
      [19.8, 63.5],
      [27, 54],
      [4.6, 52.65],
      [7.5, 44.1],
      [5.5, 31.4],
    ])
      expect(pick(x, z)).toBeUndefined()
  })

  it('respects access rules in both directions and keeps walks clear of walls and private rooms', () => {
    const checked = new Set<string>()
    for (const { level, points } of facilityWalks()) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i]
        const key = level + ':' + [a, b].sort().join('/')
        if (checked.has(key)) continue
        checked.add(key)
        checkSegment(level, a, b)
      }
    }
    expect(checked.size).toBeGreaterThan(0)
  })

  it.each([
    ['14-104', '14-312', 'court-west', -71.35, -70],
    ['14-102', '14-310', 'court-east', 45.1, 46.5],
  ] as const)(
    'continues from %s to %s around both landings on %s in either direction',
    async (from, to, id, left, right) => {
      const signal = new AbortController().signal
      const trip = facilityJourney('14', from, to, 'walk', false)
      expect(trip.steps.map((s) => s.facility.transfer)).toEqual([undefined, id, undefined])
      const up = await journeyFloors(trip, undefined, signal)
      const down = await journeyFloors(facilityJourney('14', to, from, 'walk', false), undefined, signal)
      expect(up.stretches.map((s) => s.storey)).toEqual(['14-1', '14-3'])
      const stair = up.steps[1]!
      const lower = stair.points
      const upper = stair.arrival!.points
      expect(lower.slice(-7).map(([x, z]) => [x, z])).toEqual([
        [right, 4.8],
        [right, 5.4],
        [right, 8.6],
        [right, 9.1],
        [left, 9.1],
        [left, 8.6],
        [left, 6.25],
      ])
      expect(lower.at(-1)![2]).toBeGreaterThan(4.8)
      expect(storeyElevation('14-1') + lower.at(-1)![2]).toBeCloseTo(storeyElevation('14-3') + upper[0][2])
      expect(upper.slice(0, 7).map(([x, z]) => [x, z])).toEqual([
        [left, 6.25],
        [left, 5.4],
        [left, 4.75],
        [right, 4.75],
        [right, 5.4],
        [right, 8.6],
        [right, 9],
      ])
      expect(up.stretches[0].points.slice(-lower.length)).toEqual(lower)
      expect(up.stretches[1].points.slice(0, upper.length)).toEqual(upper)
      expect(down.steps[1]?.points).toEqual([...upper].reverse())
      expect(down.steps[1]?.arrival?.points).toEqual([...lower].reverse())
      expect(down.stretches).toEqual(
        [...up.stretches].reverse().map((s) => ({ ...s, points: [...s.points].reverse() })),
      )
    },
  )

  it('uses the nearest cross corridor between washrooms and between courts', () => {
    for (const [from, to, z] of [
      ['14-WC-WEST', '14-WC-EAST', -18.8],
      ['14-268', '14-270', 0.5],
    ] as const) {
      const trip = facilityJourney('14', from, to, 'walk', false)
      expect(trip.steps).toHaveLength(1)
      const points = trip.steps[0].facility.points
      const crossing = points.findIndex(([x]) => x > 0)
      expect(crossing).toBeGreaterThan(0)
      expect(points[crossing - 1][1]).toBe(z)
      expect(points[crossing][1]).toBe(z)
    }
  })

  it('ends each upper lab office approach 40 cm outside the centre of its door', () => {
    const { floor } = cut('11-2')
    const stops = destinations.filter((d) => d.level === '11-2' && !['11-201', '11-205'].includes(d.id))
    expect(stops).toHaveLength(5)
    for (const {
      id,
      at: [x, z],
    } of stops) {
      const trip = facilityJourney('11', '11-121', id, 'walk', false)
      const path = trip.steps.at(-1)!.facility.points
      expect(path.slice(-2)).toEqual([
        [0.65, z],
        [x, z],
      ])
      const door = x < 0.65 ? x - 0.4 : x + 0.4
      const matches = floor.roomDoors!.filter((i) => {
        const [a, , b, c, , d] = floor.doors.slice(i * 18, i * 18 + 6)
        // The door is in the middle of its wall.
        return Math.abs(a - door) < 0.11 && a === c && Math.abs((b + d) / 2 - z) < 0.06
      })
      expect(matches, id).toHaveLength(1)
    }
  })

  it('leaves the upper lobby through the double doors from both the stair and elevator', () => {
    for (const profile of ['walk', 'nosteps'] as const) {
      const trip = facilityJourney('14', '14-200', '14-304', profile, false)
      const path = trip.steps.at(-1)!.facility.points
      expect(path.slice(-3)).toEqual([
        [3.75, 39.7],
        [3.75, 35],
        [-1.8, 34],
      ])
    }
  })

  it('follows the oval without spanning the void and keeps painted lines inside the playing areas', () => {
    const upper = cut('14-3')
    expect(upper.pick(-1.8, 34)).toBe('14-304')
    expect(upper.pick(-60, 33)).toBe('14-306')
    expect(upper.pick(38.7, 33)).toBe('14-308')
    for (const x of [-39, 0, 26]) expect(upper.pick(x, 7)).toBeUndefined()
    for (const level of ['14-1', '14-3'] as const) {
      const { pick, floor } = cut(level)
      const lines = floor.cells!.flatMap((cell) => [...(cell.markings ?? []), ...(cell.yellowMarkings ?? [])])
      expect(lines.length).toBeGreaterThan(0)
      for (let i = 0; i < lines.length; i += 6) {
        const [x, , z, u, , v] = lines.slice(i, i + 6)
        for (const t of [0, 0.5, 1])
          expect(pick(x + t * (u - x), z + t * (v - z)), lines.slice(i, i + 6).join(',')).toBe(
            level === '14-3' ? '14-304' : x < 0 ? '14-104' : '14-102',
          )
      }
    }
  })
})
