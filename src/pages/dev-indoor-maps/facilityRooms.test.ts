import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import type { FacilityLevel } from './facilityRoutes'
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
  it('keeps all visible tops pickable at their own height and the directory unchanged', () => {
    expect(floors.flatMap((f) => f.rooms)).toHaveLength(24)
    for (const { id } of plans.floors) {
      const { scene, floor, pick } = cut(id)
      expect(scene.colours.length).toBe(scene.positions.length)
      expect(scene.positions.every(Number.isFinite)).toBe(true)
      expect(scene.rooms.size).toBe(floor.cells!.length)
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

  it('separates the courts and the two halls without claiming their common walkways', () => {
    const lower = cut('14-1')
    expect(lower.pick(-19, 8)).toBe('14-104')
    expect(lower.pick(24, 6)).toBe('14-102')
    expect(lower.pick(2.2, 19.8)).toBeUndefined()
    const main = cut('14-2')
    expect(main.pick(5.3, 8)).toBe('14-270')
    expect(main.pick(-4, 7)).toBe('14-268')
    expect(main.pick(3.8, 1.3)).toBeUndefined()
    expect(cut('14-3').pick(-1.8, 34)).toBeUndefined()
  })
})
