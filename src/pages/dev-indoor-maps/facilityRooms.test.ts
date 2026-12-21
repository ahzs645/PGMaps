import { readFileSync } from 'node:fs'
import booleanIntersects from '@turf/boolean-intersects'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { destinations, facilityJourney, type FacilityLevel } from './facilityRoutes'
import { facilityLegend, facilityUses } from './facilityPalette'
import { facilityFloorScene, storeyElevation, venueFrame, venueOf } from './mapFloors'
import { readFacilityFloors, roomAt, type FacilityDetails } from './roomAreas'
import type { VisitorFloors } from './visitorFloors'

const read = (file: string) => JSON.parse(readFileSync(new URL('./' + file, import.meta.url), 'utf8'))
const plans: VisitorFloors = read('facility-floors.json')
const details: FacilityDetails = read('facility-cells.json')
const floors = readFacilityFloors(plans, details).buildings.flatMap((b) => b.floors)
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

describe('CAD room cutaways', () => {
  it('keeps passage doors when hiding room sills and leaves every pick intact', () => {
    for (const { id } of plans.floors) {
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
    for (const { id } of plans.floors) {
      const { scene, floor, pick } = cut(id)
      expect(scene.colours.length).toBe(scene.positions.length)
      expect(scene.positions.every(Number.isFinite)).toBe(true)
      expect(scene.rooms.size).toBe(floor.cells!.length)
      const colours = floor.cells!.flatMap(({ use }) => (use === 'walkway' ? [] : [facilityUses[use][0]]))
      expect(new Set(facilityLegend(id, false).map((e) => e.colour))).toEqual(new Set(colours))
      for (const cell of floor.cells!) {
        const key = pick(...cell.at)!
        const area = scene.rooms.get(key)!
        expect(area.height / scene.frame.metre - storeyElevation(id)).toBeCloseTo(id.startsWith('11-') ? 0.6 : 0.015, 4)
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
    for (const [x, z] of [
      [-5, 8],
      [4.2, -5.6],
      [0.6, -12],
      [-3.8, -15.6],
      [0.5, -15.9],
      [4.2, -4.9],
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

  it('draws both flights and a turning landing in each Lower stair bay', () => {
    const { floor, scene, pick } = cut('14-1')
    for (const [start, end] of [
      [-72, -69],
      [44.5, 47.2],
    ]) {
      const heights = new Set<number>()
      for (let i = 0; i < floor.stairs.length; i += 9) {
        const [x, y, z] = floor.stairs.slice(i, i + 3)
        if (x > start && x < end && z >= 5.4 && z <= 8.6 && y >= 0.03) heights.add(y)
      }
      expect(heights.size).toBe(20)
      expect(heights.has(0.3)).toBe(true)
      expect(heights.has(0.6)).toBe(true)
      expect(pick((start + end) / 2, 9)).toBeUndefined()
    }
    const top = (storeyElevation('14-1') + 0.62) * scene.frame.metre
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
    expect(pick(-1.4, 47.3)).toBe('14-206')
    expect([...scene.rooms.values()].filter((area) => area.unlisted === 'Office')).toHaveLength(10)
    for (const [x, z] of [
      [19.8, 63.5],
      [27, 54],
      [5.1, 52.5],
      [7.5, 44.1],
      [5.5, 31.4],
    ])
      expect(pick(x, z)).toBeUndefined()
  })

  it('keeps the brochure approaches on the public side of all CAD walls, with either transfer choice', () => {
    for (const { id } of destinations.filter((d) => /^14-[A-Z]/.test(d.id))) {
      for (const profile of ['walk', 'nosteps'] as const) {
        for (const {
          facility: { level, points },
        } of facilityJourney('14', '14-200', id, profile, false).steps) {
          if (!points.length) continue
          const { strokes } = floors.find((f) => f.id === level)!
          for (let i = 0; i < strokes.length; i += 6) {
            const [x, , z, u, , v] = strokes.slice(i, i + 6)
            const hit = booleanIntersects(
              { type: 'LineString', coordinates: points },
              {
                type: 'LineString',
                coordinates: [
                  [x, z],
                  [u, v],
                ],
              },
            )
            if (hit) throw Error(`${id} crosses a wall on ${level} at ${x},${z}`)
          }
        }
      }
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
      const lines = floor.cells!.flatMap((cell) => cell.markings ?? [])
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
