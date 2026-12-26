import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { hillHeight, terracePlace, withTerrace } from './diningTerrace'
import terrace from './dining-terrace.json'
import { venueFrame } from './mapFloors'
import { walls } from './outdoorPieces'

const shell = decodeOpenIndoorDrawing(
  gunzipSync(new Uint8Array(readFileSync(new URL('campus-exterior.bin', import.meta.url)))),
)
const dressed = withTerrace(shell)
const added = dressed.positions.subarray(shell.positions.length)
/** Metres east of the terrace's east wall, metres north of its south-east corner, and metres above Floor 1. */
const places = Array.from({ length: added.length / 3 }, (_, i) => {
  const [x, z] = [added[3 * i] - terrace.corner[0], added[3 * i + 2] - terrace.corner[1]]
  const [a, b] = terrace.out
  return [a * x + b * z, b * x - a * z, added[3 * i + 1]]
})

describe('The terrace by the Dining Hall', () => {
  it('moves only the terrace and leaves the rest of the building as it was', () => {
    const p = shell.positions
    const place = (x: number, z: number) => {
      const [east, south] = [x - terrace.corner[0], z - terrace.corner[1]]
      const [a, b] = terrace.out
      return [a * east + b * south, b * east - a * south]
    }
    let changed = 0
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = dressed.positions.subarray(i, i + 3)
      const far = Math.hypot(x - p[i], z - p[i + 2])
      if (y === p[i + 1] && far === 0) continue
      changed++
      expect(y).toBe(p[i + 1])
      expect(y).toBeLessThan(4.42)
      expect(far).toBeLessThan(1.8)
      const [east, north] = place(x, z)
      expect(east > -15 && east < 0.3 && north > -0.3 && north < 20.7).toBe(true)
    }
    expect(changed).toBeGreaterThan(8)
    const more = dressed.indices.length - shell.indices.length
    const kept = [...dressed.indices.subarray(0, shell.common), ...dressed.indices.subarray(shell.common + more)]
    // The few that end on the terrace's new corner by Building 03.
    const other = kept.filter((v, i) => v !== shell.indices[i])
    expect(other.length).toBeLessThan(9)
    expect(other.every((v) => v >= p.length / 3 && v < p.length / 3 + 2)).toBe(true)
  })

  it('stays on the terrace and leaves the end of the walk open for its bench', () => {
    const [from, to] = terrace.gap
    for (const [east, north, up] of places) {
      expect(east).toBeGreaterThan(-15)
      expect(east).toBeLessThan(0.2)
      // The wall goes round the corner to Building 03.
      expect(north).toBeGreaterThan(east < -13.3 ? -2.2 : -0.2)
      expect(north).toBeLessThan(20)
      expect(up).toBeLessThan(6.2)
      if (east > -1) expect(north < from + 0.25 || north > to - 0.05).toBe(true)
    }
  })

  it('has the hill climb to just under the walk, and fall away from it', () => {
    const deck = 760.9 + 4.4
    const [from, to] = terrace.gap
    for (let north = from; north <= to; north += 0.5) {
      expect(hillHeight(0, north)!).toBeLessThan(deck)
      expect(hillHeight(0, north)!).toBeGreaterThan(deck - 0.8)
      for (let east = 1; east <= 12; east++)
        expect(hillHeight(east, north)!).toBeLessThan(hillHeight(east - 1, north)! + 0.05)
    }
    expect(hillHeight(5, -5)).toBeUndefined()
    expect(hillHeight(5, 30)).toBeUndefined()
  })

  it('holds the hill up with its block wall', () => {
    const [wall] = walls
    const [lng, lat] = venueFrame('main', fitCampus(original)).at(...terracePlace(0, wall.thick / 2 - wall.back))
    expect(Math.abs(wall.at[0] - lng) * 65_600).toBeLessThan(0.3)
    expect(Math.abs(wall.at[1] - lat) * 111_300).toBeLessThan(0.3)
    expect(wall.tops.at(-1)![0]).toBe(terrace.wall)
    // Its top stays near the hill beside it, above the car park at its foot.
    for (const [along, top] of wall.tops) {
      const over = hillHeight(along, -1)! + top - hillHeight(along, 1.2)!
      expect(over).toBeGreaterThan(-1)
      expect(over).toBeLessThan(1)
    }
  })
})
