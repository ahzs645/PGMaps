import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fitCampus, original } from './alignment'
import { partAt, standsWhole } from './buildingParts'
import type { Campus } from './campus'
import grid from './campus-ground.json'
import { groundReader } from './campusGround'
import { floorGround } from './floorGroundBuild'
import { withOutsideNow } from './floorOutside'
import { gradedHeight, gradeGrid, limitAt, readGrade, readLimit } from './groundLimits'
import { packed, surveyed } from './groundGradeBuild'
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
  /** The flat faces of the parts that stay whole. */
  const standing: [number, number][][] = []
  const { positions: p, indices } = exterior
  for (let i = 0; i < indices.length; i += 3) {
    const k = [0, 1, 2].map((c) => 3 * indices[i + c])
    const ups = k.map((v) => p[v + 1])
    if (Math.max(...ups) - Math.min(...ups) > 0.01) continue
    const [x, z] = [0, 2].map((axis) => k.reduce((sum, v) => sum + p[v + axis], 0) / 3)
    if (standsWhole(partAt(x, z), '1')) standing.push(k.map((v) => [p[v], p[v + 2]]))
  }
  return { scene: mainFloorScene('1', drawing, directory, frame, false, undefined, 'plan', own), standing }
}

let caps: Uint16Array
/** Run with `GRADE=write` after `campus-grade.bin`, Floor 1 or the buildings that it leaves standing change. */
beforeAll(() => {
  const { scene, standing } = floor1()
  caps = floorGround(scene, grid.floor1, standing, frame, grade, heights)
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
