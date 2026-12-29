import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import grid from './campus-ground.json'
import { groundReader } from './campusGround'
import { hideWalls, plainShell } from './exteriorShell'
import { gradedHeight, readGrade } from './groundLimits'
import { withLawn } from './labLawn'
import { stairs } from './outdoorPieces'

const read = (name: string) => new Uint8Array(readFileSync(new URL(name, import.meta.url)))
const json = (name: string) => JSON.parse(new TextDecoder().decode(read(name)))
const drawn = hideWalls(
  plainShell(decodeOpenIndoorDrawing(gunzipSync(read('campus-exterior.bin'))), json('exterior-walls.json')),
  json('buried-walls.json'),
)
const open = withLawn(drawn)

type Spot = [number, number, number]
const triangles = ({ positions: p, indices }: { positions: Float32Array; indices: Uint32Array }) =>
  Array.from({ length: indices.length / 3 }, (_, i) =>
    [0, 1, 2].map((k): Spot => {
      const v = 3 * indices[3 * i + k]
      return [p[v], p[v + 1], p[v + 2]]
    }),
  )
/** How high the drawing is over a place on the plan, from the lowest flat face up. */
const over = (all: Spot[][], x: number, z: number) =>
  all.flatMap((three) => {
    const [[ax, y, az], [bx, , bz], [cx, , cz]] = three
    if (three.some((corner) => Math.abs(corner[1] - y) > 0.01)) return []
    const sides = [
      (bx - ax) * (z - az) - (bz - az) * (x - ax),
      (cx - bx) * (z - bz) - (cz - bz) * (x - bx),
      (ax - cx) * (z - cz) - (az - cz) * (x - cx),
    ]
    return sides.every((s) => s >= 0) || sides.every((s) => s <= 0) ? [y] : []
  })

describe('The lawn west of the Teaching Laboratory', () => {
  const [before, after] = [triangles(drawn), triangles(open)]
  /** The steps, the walk above them, the path to the door and the lawn north of it. */
  const lawn = [
    [-27.4, -130.8],
    [-31, -129.6],
    [-21, -132.6],
    [-26, -138],
  ]

  it('is open ground, where the drawing has paving under it', () => {
    for (const [x, z] of lawn) {
      expect(over(before, x, z).map((y) => Math.round(y * 10) / 10)).toEqual([4.4])
      expect(over(after, x, z)).toEqual([])
    }
  })

  it('leaves the rest of the drawing', () => {
    // Beside Building 07, the walk between 07 and 09, and rooms of 08.
    for (const [x, z] of [
      [20, 60],
      [10, -60],
      [-20, -120],
      [-15, -128],
    ])
      expect(over(after, x, z)).toEqual(over(before, x, z))
    const keys = (all: Spot[][]) =>
      all.map((three) => three.map((spot) => spot.map((v) => v.toFixed(3)).join()).join(' '))
    const known = new Set(keys(before))
    const [gone, added] = [new Set(keys(after)), keys(after).filter((key) => !known.has(key))]
    const lost = before.filter((_, i) => !gone.has(keys([before[i]])[0]))
    expect(lost.length).toBeGreaterThan(40)
    expect(lost.length).toBeLessThan(60)
    for (const three of lost)
      for (const [x, y, z] of three) {
        expect(y).toBeLessThan(4.41)
        expect(x > -36.2 && x < -17.5 && z > -149.8 && z < -108.5).toBe(true)
      }
    // Only walls down to the ground come in their place.
    expect(added.length % 2).toBe(0)
    expect(added.length).toBeLessThan(80)
  })

  it('keeps the walls that the ground may cover first, and those drawn without colour before them', () => {
    expect(open.hidden! % 3).toBe(0)
    expect(open.hidden).toBeLessThanOrEqual(drawn.hidden)
    expect(open.solidEnd - open.common).toBeLessThan(drawn.solidEnd - drawn.common)
    // Each of the building's walls beside the lawn goes on down to Floor 1.
    const covered = after.slice(open.hidden! / 3, open.common / 3)
    for (const [x, z] of [
      [-20.6, -131.19],
      [-19.2, -137.5],
      [-24.09, -112.6],
    ]) {
      const here = covered.filter((three) => {
        const [xs, zs] = [0, 2].map((k) => three.map((spot) => spot[k]))
        const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
        return x > west - 0.1 && x < east + 0.1 && z > north - 0.1 && z < south + 0.1
      })
      const heights = here.flatMap((three) => three.map((spot) => spot[1]))
      expect(Math.min(...heights)).toBe(0)
      expect(Math.max(...heights)).toBeGreaterThan(7)
    }
  })

  it('has the walk and the foot of its steps at the surveyed heights', () => {
    const flight = stairs.find(({ id }) => id === 'building-08-west')!
    const grade = readGrade(read('campus-grade.bin'))
    const survey = groundReader(grid, read('campus-ground.bin'))
    const height = ([lng, lat]: readonly [number, number]) => gradedHeight(grade, lng, lat, survey([lng, lat]) ?? NaN)
    // Half a metre beyond each end, where the walk is level.
    const [foot, head] = [-0.33, 1.33].map((t) =>
      height([0, 1].map((k) => flight.foot[k] + (flight.head[k] - flight.foot[k]) * t) as [number, number]),
    )
    expect(Math.abs(foot - 765.86)).toBeLessThan(0.05)
    expect(Math.abs(head - 766.84)).toBeLessThan(0.08)
    expect(Math.abs(head - foot - flight.rise!)).toBeLessThan(0.05)
  })
})
