import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fitCampus, original } from './alignment'
import type { Campus } from './campus'
import grid from './campus-ground.json'
import { groundReader } from './campusGround'
import outlines from './floor-outlines.json'
import { floorGround, slope } from './floorGroundBuild'
import { withOutsideNow } from './floorOutside'
import { gradedHeight, gradeGrid, limitAt, readGrade, readLimit } from './groundLimits'
import { fill, packed, surveyed } from './groundGradeBuild'
import { lngLat } from './mercator'
import { mainFloorScene, venueFrame } from './mapFloors'
import { modelRooms } from './modelNumbers'
import { outsideOf } from './outsideGroups'
import { readDetails } from './roomAreas'
import visitor from './visitor.json'

vi.mock('maplibre-gl', () => ({ addProtocol: () => {} }))

const url = (name: string) => new URL('./' + name, import.meta.url)
const read = (name: string) => readFileSync(url(name))
const frame = venueFrame('main', fitCampus(original))
const grade = readGrade(new Uint8Array(read('campus-grade.bin')))
const { heights } = surveyed(groundReader(grid, new Uint8Array(read('campus-ground.bin'))))
const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }

function floor1() {
  const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
    filter: ({ name }) => /^assets\/1-.*\.bin$/.test(name),
  })
  const [tile] = Object.values(tiles)
  const rooms = modelRooms(JSON.parse(read('model-numbers.json').toString()), visitor.sha256, directory)
  const details = readDetails(
    read('floor-details-1.bin'),
    createHash('sha256').update(tile).digest('hex'),
    rooms.filter((r) => r.floor === '1'),
  )
  const exterior = decodeOpenIndoorDrawing(gunzipSync(read('campus-exterior.bin')))
  const { drawing, own } = withOutsideNow(
    { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details },
    '1',
    exterior,
    outsideOf('main'),
    'real',
  )
  return mainFloorScene('1', drawing, directory, frame, false, undefined, 'plan', own)
}

let caps: Uint16Array
let scene: ReturnType<typeof floor1>
/** Run with `GRADE=write` after `campus-grade.bin` or Floor 1 change. */
beforeAll(() => {
  scene = floor1()
  caps = floorGround(scene, grid.floor1, grade, heights)
  if (process.env.GRADE === 'write') writeFileSync(url('campus-floor-ground.bin'), gzipSync(packed(caps), { level: 9 }))
}, 60_000)

const { west, north, step, columns } = gradeGrid
const cells = ([lng, lat]: readonly number[]) => [(lng - west) / step[0] - 0.5, (north - lat) / step[1] - 0.5] as const
/** The ground of the closed campus, and with Floor 1 open. */
const drawn = (at: readonly number[]) => {
  const [x, y] = cells(at)
  const closed = gradedHeight(grade, at[0], at[1], heights[Math.round(y) * columns + Math.round(x)])
  const cap = limitAt(caps, x, y)
  return { closed, open: closed > cap ? cap : closed }
}

describe('the ground under an open Floor 1', () => {
  it('is the one worked out from the drawings', () => {
    const kept = readLimit(new Uint8Array(read('campus-floor-ground.bin')))
    expect(kept.every((h, i) => h === caps[i])).toBe(true)
  })

  it('is under the floor of every room, where it was up to the terrace', () => {
    const rooms = modelRooms(JSON.parse(read('model-numbers.json').toString()), visitor.sha256, directory)
    const wrong: string[] = []
    let raised = 0
    for (const { floor, number, at, height } of rooms) {
      if (floor !== '1') continue
      const place = cells(frame.at(...at))
      const cap = limitAt(caps, ...place)
      if (!(cap < grid.floor1 + height - 0.1)) wrong.push(`${number} ${(cap - grid.floor1).toFixed(2)} ${height}`)
      // The survey has nothing under a roof, and the limit there is the terrace's.
      raised += Number(limitAt(grade.high, ...place) > grid.floor1 + 4)
    }
    expect(wrong).toEqual([])
    expect(raised).toBeGreaterThan(100)
  })

  /** Each level floor and ramp of Floor 1, its corners in cells and in metres over the floor. */
  const surfaces = () => {
    const { positions, indices, frame } = scene
    const out: (readonly [number, number, number])[][] = []
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const v = 3 * indices[i + k]
        const place = cells(lngLat([positions[v] + frame.origin[0], positions[v + 1] + frame.origin[1]]))
        return [...place, positions[v + 2] / frame.metre - grid.floor1] as const
      })
      const [low, high] = [Math.min, Math.max].map((take) => take(...corners.map(([, , h]) => h)))
      if (low > -1.6 && high < 1.35 && slope(corners) <= 0.2) out.push(corners)
    }
    return out
  }
  const size = gradeGrid.columns * gradeGrid.rows
  const around = (cell: number, reach: number) =>
    Array.from({ length: (2 * reach + 1) ** 2 }, (_, i) => {
      const side = 2 * reach + 1
      return cell + (Math.floor(i / side) - reach) * columns + (i % side) - reach
    })
  const metres = (cell: number) => `${cell % columns},${Math.floor(cell / columns)}`

  it('is under every ramp and level floor, but for the rim', () => {
    const lowest = new Float32Array(size).fill(Infinity)
    for (const corners of surfaces()) fill(corners, (cell, h) => (lowest[cell] = Math.min(lowest[cell], h)))
    const wrong: string[] = []
    lowest.forEach((height, cell) => {
      if (height === Infinity || !(caps[cell] / 100 + gradeGrid.base - grid.floor1 > height - 0.1)) return
      if (around(cell, 3).every((other) => lowest[other] < Infinity)) wrong.push(metres(cell))
    })
    expect(wrong).toEqual([])
  })

  it('is out of sight under what stands higher, like a ramp with open sides, and in every hole', () => {
    const NONE = 0
    const [LOW, HIGH, CLOSED, SUNK] = [1, 2, 4, 8]
    const seen = new Uint8Array(size)
    for (const corners of surfaces()) {
      const high = Math.max(...corners.map(([, , h]) => h))
      const own = high < -0.6 ? SUNK | LOW : high < 0.05 ? LOW : HIGH
      fill(corners, (cell) => (seen[cell] |= own))
    }
    for (const gap of outlines['1'].gaps) {
      const corners = [0, 2, 4].map((i) => [...cells(frame.at(gap[i] / 10, gap[i + 1] / 10)), 0] as const)
      fill(corners, (cell) => (seen[cell] |= CLOSED))
    }
    // The edges run between the cells, so a cell counts when all round it are the same.
    const under: string[] = []
    seen.forEach((own, cell) => {
      if (own !== HIGH || around(cell, 1).some((other) => seen[other] !== HIGH)) return
      if (around(cell, 6).some((other) => seen[other] & LOW)) under.push(metres(cell))
    })
    expect(under).toEqual([])
    // One that lies higher than the lowest slab, as the seventh number has it, must not lie over that slab.
    const over: string[] = []
    for (const gap of outlines['1'].gaps) {
      const corners = [0, 2, 4].map((i) => [...cells(frame.at(gap[i] / 10, gap[i + 1] / 10)), 0] as const)
      if (gap[6])
        fill(corners, (cell) => void (around(cell, 1).every((c) => seen[c] & SUNK) && over.push(metres(cell))))
    }
    expect(over).toEqual([])

    const done = new Uint8Array(size)
    const holes: string[] = []
    seen.forEach((own, first) => {
      if (own !== NONE || done[first]) return
      const hole = [first]
      done[first] = 1
      for (const cell of hole)
        for (const next of [cell - 1, cell + 1, cell - columns, cell + columns])
          if (seen[next] === NONE && !done[next]) {
            done[next] = 1
            hole.push(next)
          }
      if (hole.length > 4 && hole.length < 160) holes.push(`${metres(first)} ${hole.length}`)
    })
    expect(holes).toEqual([])
  })

  it('is as before outside the walls', () => {
    const { closed, open } = drawn([-122.81385, 53.8933])
    expect(open).toBe(closed)
    let covered = 0
    caps.forEach((cap) => (covered += Number(cap > 0)))
    // A quarter of a square metre each.
    expect(covered / 4).toBeGreaterThan(20_000)
    expect(covered / 4).toBeLessThan(50_000)
  })
})
