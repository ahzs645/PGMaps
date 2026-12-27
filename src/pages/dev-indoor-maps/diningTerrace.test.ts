import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { hillHeight, loweredTerrace, movedTerrace, TERRACE, terracePlace, withTerrace } from './diningTerrace'
import terrace from './dining-terrace.json'
import { venueFrame } from './mapFloors'
import { walls } from './outdoorPieces'
import { withOutside } from './outside'
import { outsideOf } from './outsideGroups'
import { holds } from './shellSurfaces'
import { footing } from './walk/footing'

const shell = decodeOpenIndoorDrawing(
  gunzipSync(new Uint8Array(readFileSync(new URL('campus-exterior.bin', import.meta.url)))),
)
const PLAZA = 4.4
/** Metres east of the terrace's east wall, and metres north of its south-east corner. */
const place = (x: number, z: number) => {
  const [east, south] = [x - terrace.corner[0], z - terrace.corner[1]]
  const [a, b] = terrace.out
  return [a * east + b * south, b * east - a * south]
}
const levelAt = (x: number, z: number) => {
  const [east, north] = place(x, z)
  return terrace.level.find(({ area }) => holds(area, east, north))?.to
}

describe('The terrace by the Dining Hall', () => {
  it('moves only the walls of the terrace', () => {
    const p = shell.positions
    const moved = movedTerrace(shell)
    let changed = 0
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = moved.positions.subarray(i, i + 3)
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
  })

  it('brings the deck down inside its edge and nowhere else', () => {
    /** The area of the flat deck, by its height, and whether a piece is where it should be. */
    const deckOf = ({ positions: p, colors, indices }: Pick<typeof shell, 'positions' | 'colors' | 'indices'>) => {
      const sizes = new Map<number, number>()
      const wrong: number[][] = []
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[i + k])
        if (((colors[a] << 16) | (colors[a + 1] << 8) | colors[a + 2]) !== 0xd5dedf) continue
        const up = Math.round(p[a + 1] * 100) / 100
        if ([b, c].some((v) => Math.abs(p[v + 1] - up) > 0.006) || ![PLAZA, 3.6, 3.03].includes(up)) continue
        const size = Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2])) / 2
        if (size < 1e-4) continue
        sizes.set(up, (sizes.get(up) ?? 0) + size)
        const [x, z] = [0, 2].map((k) => (p[a + k] + p[b + k] + p[c + k]) / 3)
        if ((levelAt(x, z) ?? PLAZA) !== up) wrong.push([...place(x, z), up])
      }
      return { sizes, wrong }
    }
    const before = deckOf(movedTerrace(shell)).sizes
    const { sizes, wrong } = deckOf(loweredTerrace(movedTerrace(shell)))
    expect(wrong).toEqual([])
    expect(sizes.get(3.6)).toBeGreaterThan(400)
    const all = [...sizes.values()].reduce((sum, size) => sum + size, 0)
    expect(all).toBeCloseTo(
      [...before.values()].reduce((sum, size) => sum + size, 0),
      1,
    )
  })

  it('has the edge that its group cuts out of the open floors', () => {
    const group = outsideOf('main').find(({ id }) => id === 'dining-terrace')!
    const cuts = group.cuts!.filter(({ of }) => of?.includes('deck'))
    expect(cuts.map(({ area }) => area)).toEqual(terrace.level.map(({ area }) => area))
  })

  it.each(['simple', 'real'] as const)('can be walked to from the plaza, %s', (look) => {
    const { positions, indices } = withOutside(withTerrace(shell), outsideOf('main'), look)
    const stand = footing([{ positions, indices }])
    /** Along a line, by the highest thing to stand on: where it ends, and the highest step. */
    const walk = (spots: number[][], start: number) => {
      let [height, most] = [start, 0]
      for (let k = 0; k + 1 < spots.length; k++) {
        const [[e, n], [f, m]] = [spots[k], spots[k + 1]]
        const count = Math.ceil(Math.hypot(f - e, m - n) / 0.05)
        for (let i = 0; i <= count; i++) {
          const at = [e + ((f - e) * i) / count, n + ((m - n) * i) / count]
          const [x, z] = terracePlace(at[0], at[1])
          const next = stand.under(x, z, height)
          expect(next, at.join()).toBeDefined()
          expect(stand.push(x, z, next!), at.join()).toBeUndefined()
          most = Math.max(most, Math.abs(next! - height))
          height = next!
        }
      }
      return { height, most }
    }
    const gap = (terrace.gap[0] + terrace.gap[1]) / 2
    const steps = [
      [-38.5, 6],
      [-34, 6],
      [-14, gap],
      [-1.5, gap],
    ]
    const down = walk(steps, PLAZA)
    expect(down.height).toBeCloseTo(3.6, 2)
    expect(down.most).toBeLessThan(0.17)
    const up = walk([...steps].reverse(), 3.6)
    expect(up.height).toBeCloseTo(PLAZA, 2)
    expect(up.most).toBeLessThan(0.17)
    // The ramp beside the steps, and a door of the Dining Hall.
    const ramp = [
      [-38.5, 1.15],
      [-24.5, 1.15],
      [-23.44, 15.5],
    ]
    expect(walk(ramp, PLAZA)).toMatchObject({ height: expect.closeTo(3.6, 2) })
    expect(walk(ramp, PLAZA).most).toBeLessThan(0.05)
  })

  it('has the hill climb to just under the walk, and fall away from it', () => {
    const deck = 760.9 + TERRACE
    const [from, to] = terrace.gap
    for (let north = from; north <= to; north += 0.5) {
      expect(hillHeight(0, north)!).toBeLessThan(deck)
      expect(hillHeight(0, north)!).toBeGreaterThan(deck - 0.25)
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
