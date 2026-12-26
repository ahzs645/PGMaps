import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { doorSill, doorVertices, stepFoot, wallDoors, type WallDoor } from './exteriorDoors'
import { withLawn } from './labLawn'
import { hideWalls, plainShell, storeyWalls } from './exteriorShell'
import { planExits } from './floorPlanSource'
import { storeyElevation, venueFrame, venues } from './mapFloors'
import { createWalking } from './walking'

const file = (name: string) => new Uint8Array(readFileSync(new URL(name, import.meta.url)))
const json = (name: string) => JSON.parse(new TextDecoder().decode(file(name)))
const shell = (name: string) => decodeOpenIndoorDrawing(gunzipSync(file(name)))
const shells = {
  main: storeyWalls(
    withLawn(
      hideWalls(plainShell(shell('campus-exterior.bin'), json('exterior-walls.json')), json('buried-walls.json')),
    ),
    json('wall-storeys.json'),
  ),
  '11': shell('lab-exterior.bin'),
  '14': shell('sport-exterior.bin'),
}
const network = createWalking(json('trails.json'), json('campus-paths.json'), json('approaches.json'))
const { doors, missing } = wallDoors(network, shells)

/** How far along the door's own way out, from this far inside it, the closed building has faces. */
function facesThrough({ venue, at, out, sill }: WallDoor) {
  const { positions: p, indices } = shells[venue]
  const [nx, nz] = out
  const y = sill + 1.6
  const found: number[] = []
  for (let i = 0; i < indices.length; i += 3) {
    // Along the way out, across it and up: the ray is where the last two are 0.
    const [a, b, c] = [0, 1, 2].map((k) => {
      const v = 3 * indices[i + k]
      const [x, z] = [p[v] - at[0], p[v + 2] - at[1]]
      const h = p[v + 1] === 0 && y < 0 ? -9 : p[v + 1]
      return [x * nx + z * nz, z * nx - x * nz, h - y]
    })
    const area = (u: number[], v: number[]) => u[1] * v[2] - v[1] * u[2]
    const whole = area(a, b) + area(b, c) + area(c, a)
    if (Math.abs(whole) < 1e-9) continue
    const parts = [area(b, c), area(c, a), area(a, b)].map((part) => part / whole)
    if (parts.every((part) => part >= 0)) found.push(parts[0] * a[0] + parts[1] * b[0] + parts[2] * c[0])
  }
  return found
}

describe('the doors on the closed buildings', () => {
  it('has one for every entrance that directions and the floor plans have', () => {
    expect(missing).toEqual([])
    expect(doors).toHaveLength(planExits(network).length)
    expect(new Set(doors.map(({ id }) => id)).size).toBe(doors.length)
    expect(venues.filter((venue) => !doors.some((door) => door.venue === venue))).toEqual([])
  })

  it('stands on the outside of a wall, with nothing of the building in front', () => {
    for (const door of doors) {
      const faces = facesThrough(door)
      expect(Math.min(...faces.map((off) => Math.abs(off))), door.id).toBeLessThan(0.1)
      expect(
        faces.filter((off) => off > 0.05 && off < 5),
        door.id,
      ).toEqual([])
    }
  })

  it('looks away from the room it leads to, near the sill of its path', () => {
    const exits = planExits(network)
    for (const { id, storey, at, out } of doors) {
      const near = exits
        .filter(({ floor }) => floor === storey)
        .map(({ points }) => ({ from: points.at(-2)!, sill: points.at(-1)! }))
        .sort(
          (a, b) => Math.hypot(a.sill[0] - at[0], a.sill[1] - at[1]) - Math.hypot(b.sill[0] - at[0], b.sill[1] - at[1]),
        )[0]
      const { from, sill } = near
      expect(Math.hypot(...out), id).toBeCloseTo(1, 6)
      expect((sill[0] - from[0]) * out[0] + (sill[1] - from[1]) * out[1], id).toBeGreaterThan(0)
      // 08-267 has its sill at a stair behind the outside wall.
      expect(Math.hypot(sill[0] - at[0], sill[1] - at[1]), id).toBeLessThan(id === '08-267' ? 7 : 2.6)
    }
  })

  it('has its sill on its own floor', () => {
    for (const door of doors) {
      const above = doorSill(door) - storeyElevation(door.storey)
      // Building 08, 09 and 10 have split levels.
      expect(Math.abs(above), door.id).toBeLessThan(2.3)
      expect(door.width >= 1.5 && door.width <= 2.4, door.id).toBe(true)
    }
  })

  it('goes down to ground that is near, and no further than its step otherwise', () => {
    expect(stepFoot(760, 759)).toBeCloseTo(758.7)
    for (const terrain of [undefined, null, 0, 761, 750]) expect(stepFoot(760, terrain)).toBeCloseTo(759.85)
  })

  it('draws outside its wall, and only its step under the sill', () => {
    const frame = venueFrame('main', fitCampus(original))
    const door: WallDoor = { id: '', venue: 'main', storey: '1', at: [10, 20], out: [0, -1], sill: 1, width: 2 }
    const sill = doorSill(door, 700)
    expect(sill).toBe(701)
    const [wall, before] = [frame.put(10, 20, 0), frame.put(10, 19, 0)]
    const way = [before[0] - wall[0], before[1] - wall[1]]
    const { panels, steps } = doorVertices(frame, [door], false, 700, () => 700)
    const read = (values: Float32Array) =>
      Array.from({ length: values.length / 6 }, (_, i) => {
        const [x, y] = [values[6 * i] - wall[0], values[6 * i + 1] - wall[1]]
        return {
          out: (x * way[0] + y * way[1]) / (way[0] ** 2 + way[1] ** 2),
          up: values[6 * i + 2] / frame.metre - sill,
        }
      })
    for (const { up } of read(panels)) expect(up > -0.01 && up < 3).toBe(true)
    for (const { up } of read(steps)) expect(up > -1.35 && up < 0).toBe(true)
    for (const { out } of [...read(panels), ...read(steps)]) expect(out > -0.01 && out < 1.2).toBe(true)
  })
})
