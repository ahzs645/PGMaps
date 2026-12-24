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
  it('leaves the rest of the building as it was', () => {
    const more = dressed.indices.length - shell.indices.length
    expect(dressed.positions.subarray(0, shell.positions.length)).toEqual(shell.positions)
    expect(dressed.indices.subarray(0, shell.common)).toEqual(shell.indices.subarray(0, shell.common))
    expect(dressed.indices.subarray(shell.common + more)).toEqual(shell.indices.subarray(shell.common))
  })

  it('stays on the terrace and leaves the end of the walk open for its bench', () => {
    const [from, to] = terrace.gap
    for (const [east, north, up] of places) {
      expect(east).toBeGreaterThan(-15)
      expect(east).toBeLessThan(0.2)
      // The railing goes round the corner by Building 03.
      expect(north).toBeGreaterThan(east < -14 ? -3.3 : -0.2)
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
