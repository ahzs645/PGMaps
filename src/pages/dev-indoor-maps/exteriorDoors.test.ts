import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import doorLooks from './door-looks.json'
import buildingMaterials from './building-materials.json'
import { doorGroup, lookOf, opening } from './doorShapes'
import { doorSill, wallDoors, type WallDoor } from './exteriorDoors'
import { withLawn } from './labLawn'
import { hideWalls, plainShell, storeyWalls } from './exteriorShell'
import { planExits } from './floorPlanSource'
import { storeyElevation, venues } from './mapFloors'
import { emptyShell, toPlan, withOutside } from './outside'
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
      const above = doorSill({ ...door, lift: 0 }) - storeyElevation(door.storey)
      // Building 08, 09 and 10 have split levels, and one door is at the turn of a stair.
      expect(Math.abs(above), door.id).toBeLessThan(door.id === '14-1 gymnasium stair' ? 2.7 : 2.3)
      expect(door.width >= 1.5 && door.width <= 2.4, door.id).toBe(true)
    }
  })

  it('has a look for every way in, and none for another', () => {
    expect(Object.keys(doorLooks.doors).sort()).toEqual(doors.map(({ id }) => id).sort())
    for (const door of doors) {
      const { solid, frame, glass, leaves, seen } = lookOf(door)
      for (const material of [solid, frame, glass])
        if (material) expect(buildingMaterials.materials, door.id).toHaveProperty([material])
      expect(leaves, door.id).toBeGreaterThan(0)
      expect(['yes', 'partly', 'no'], door.id).toContain(seen)
      const { from, to } = opening(lookOf(door))
      // Directions end at its middle.
      expect(from < 0 && to > 0, door.id).toBe(true)
    }
  })

  it('gives a new way in plain glass doors of its own width', () => {
    expect(lookOf({ id: 'new', width: 1.9, lift: 0 })).toMatchObject({ seen: 'no', leaves: 2 })
    const { from, to } = opening(lookOf({ id: 'new', width: 1.9, lift: 0 }))
    expect(to - from).toBeCloseTo(1.9)
    expect(lookOf({ id: 'new', width: 1.5, lift: 0 }).leaves).toBe(1)
  })

  it('is not set into a wall that is only drawn down into the ground', () => {
    const front = (id: string) => {
      const door = doors.find((found) => found.id === id)!
      const { positions: p } = withOutside(emptyShell(), [doorGroup(door)], 'real')
      const { at, out } = door
      return Array.from(
        { length: p.length / 3 },
        (_, i) => (p[3 * i] - at[0]) * out[0] + (p[3 * i + 2] - at[1]) * out[1],
      )
    }
    expect(Math.min(...front('08-156'))).toBeCloseTo(-0.16)
    for (const id of ['10-B500', '09-260']) expect(Math.min(...front(id)), id).toBeGreaterThan(-0.05)
  })

  it('stands on its wall in the drawing colours and in it in real materials, from its sill up', () => {
    for (const door of doors) {
      const group = doorGroup(door)
      const [ox, oz] = door.out
      // The way out is on the right of the group's line, and its right is a viewer's right.
      const [x, z] = toPlan(group, [0, -1])
      expect([x - door.at[0], z - door.at[1]].map((v, k) => v - door.out[k]).every((v) => Math.abs(v) < 1e-9)).toBe(
        true,
      )
      const base = door.venue === 'main' ? undefined : storeyElevation(`${door.venue}-1`)
      const sill = doorSill(door) - (base ?? doorSill({ ...door, sill: 0, lift: 0 })) + (lookOf(door).up ?? 0)
      for (const look of ['simple', 'real'] as const) {
        const { positions: p, indices } = withOutside(emptyShell(), [group], look)
        expect(indices.length / 3, door.id).toBeLessThan(look === 'simple' ? 60 : 90)
        for (let i = 0; i < p.length; i += 3) {
          const front = (p[i] - door.at[0]) * ox + (p[i + 2] - door.at[1]) * oz
          expect(front > (look === 'simple' ? 0 : -0.2) && front < 0.12 + (lookOf(door).out ?? 0), door.id).toBe(true)
          expect(p[i + 1] > sill - 0.1 && p[i + 1] < sill + opening(lookOf(door)).top + 0.02, door.id).toBe(true)
          // At exactly 0 it would go down into the ground.
          expect(p[i + 1], door.id).not.toBe(0)
        }
      }
    }
  })
})
