import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { Floor } from '../campus'
import seen from '../door-leaves.json'
import { mainOpenings, type Opening } from '../doorOpenings'
import { indoorRow } from '../indoorPalette'
import { liftCars } from '../liftCars'
import { readDetails } from '../roomAreas'
import { HEAD, addLeaf, doorIn, doorway } from './doorLeaves'
import { collector, type Spot } from './indoorFaces'
import { eachFace } from './indoorFloor'
import { addLiftFront, liftFronts } from './liftFronts'
import { drawnSpot } from './venueFrames'

const read = (name: string) => readFileSync(new URL('../' + name, import.meta.url))
const tiles = unzipSync(new Uint8Array(read('../../../scripts/indoor-maps/visitor.zip')), {
  filter: ({ name }) => /^assets\/[1-4]-.*\.bin$/.test(name),
})
const loaded = new Map<string, ReturnType<typeof load>>()
function load(floor: string) {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith('assets/' + floor + '-'))!]
  const digest = createHash('sha256').update(tile).digest('hex')
  const details = readDetails(new Uint8Array(read(`floor-details-${floor}.bin`)), digest)
  return { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details }
}
const drawing = (floor: string) => {
  const known = loaded.get(floor) ?? load(floor)
  loaded.set(floor, known)
  return known
}
const partsOf = (add: (faces: ReturnType<typeof collector>) => void) => {
  const faces = collector('main', 0, false)
  add(faces)
  return faces.parts({}, ['doors'])
}

describe('the doors that photographs show', () => {
  it('stand each in one doorway of the drawing', () => {
    for (const { floor, at, look } of seen) {
      const openings = mainOpenings(drawing(floor))
      const own = openings.filter((line) => doorIn(floor as Floor, line)?.look === look)
      const near = own.filter(([a, b]) => Math.hypot((a[0] + b[0]) / 2 - at[0], (a[1] + b[1]) / 2 - at[1]) < 0.1)
      expect(near, floor + ' ' + at).toHaveLength(1)
    }
  })
  it('leave the doorways open that no photograph shows', () => {
    expect(mainOpenings(drawing('1')).filter((line) => doorIn('1', line))).toHaveLength(
      seen.filter(({ floor }) => floor === '1').length,
    )
  })
  it.each(['birch', 'glazed'])('can be walked through, and have a frame that cannot: %s', (look) => {
    const line: Opening = [
      [0, 0],
      [1.8, 0],
    ]
    const parts = partsOf((faces) => addLeaf(faces, line, { look }, 0))
    expect(parts.map(({ id }) => id).sort()).toEqual(['doors', 'halls'])
    for (const { positions } of parts) {
      const ups = positions.filter((_, i) => i % 3 === 1)
      expect(Math.max(...ups) - Math.min(...ups)).toBeGreaterThan(HEAD - 0.02)
    }
  })
  it('end where the wall beside them does, where the drawing has the doorway wider', () => {
    const line: Opening = [
      [0, 0],
      [1.2, 0],
    ]
    const door = { floor: '3', at: [0.6, 0], look: 'brown' }
    expect(doorway(door, line)).toEqual(line)
    expect(doorway({ ...door, end: [0.3, 0] }, line)).toEqual([[0.3, 0], line[1]])
    expect(doorway({ ...door, end: [0.9, 0] }, line)).toEqual([line[0], [0.9, 0]])
  })
  it('stand open on their hinges, clear of the way through', () => {
    const line: Opening = [
      [0, 0],
      [1.8, 0],
    ]
    const leaves = partsOf((faces) => addLeaf(faces, line, { look: 'fire', open: [0, 1] }, 0)).find(
      ({ id }) => id === 'doors',
    )!
    const spots: (readonly number[])[] = []
    for (let i = 0; i < leaves.positions.length; i += 3)
      spots.push(drawnSpot('main', [leaves.positions[i], leaves.positions[i + 2]]))
    // Each turned a quarter round its own jamb, both to the side that `open` points to.
    for (const [x, z] of spots) {
      expect(Math.min(Math.abs(x), Math.abs(x - 1.8))).toBeLessThan(0.06)
      expect(z).toBeGreaterThan(-0.06)
    }
    expect(Math.max(...spots.map(([, z]) => z))).toBeCloseTo(0.9, 1)
  })
})

describe('the doors of the lifts', () => {
  const rows = liftCars.flatMap((row) => (row.gap ? row.floors.map((floor) => ({ row, floor })) : []))
  it('are there for every lift whose door is known', () => {
    expect(liftCars.filter(({ door, gap, wall }) => !!door !== !!(gap && wall))).toEqual([])
    expect(rows.length).toBeGreaterThan(30)
  })
  // The walls that end at the doorway do so where its frame is, on every floor.
  it.each(['1', '2', '3', '4'] as const)('fill the gap in the wall of Floor %s', (floor) => {
    for (const { row, line } of liftFronts(floor)) {
      const [a, b] = line
      const run = Math.hypot(b[0] - a[0], b[1] - a[1])
      expect(run).toBeCloseTo(row.gap, 5)
      const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run]
      const spot = ([x, , z]: Spot) => [(x - a[0]) * ux + (z - a[1]) * uz, Math.abs((z - a[1]) * ux - (x - a[0]) * uz)]
      let within = 0
      eachFace(drawing(floor), floor, (...corners) => {
        const face = corners.slice(0, 3) as Spot[]
        const heights = face.map((p) => p[1])
        if (Math.max(...heights) - Math.min(...heights) < 0.3) return
        const at = face.map(spot)
        if (at.some(([, away]) => away > 0.12)) return
        const along = at.map(([t]) => t)
        // A wall that goes on past the edge of the doorway would stand in it.
        if (Math.max(...along) > 0.06 && Math.min(...along) < run - 0.06) within++
      })
      expect(within, row.lift).toBe(0)
    }
  })
  it('have white leaves', () => {
    const [front] = liftFronts('1')
    const doors = partsOf((faces) => addLiftFront(faces, front, 0)).find(({ id }) => id === 'doors')!
    expect(doors.positions.length).toBeGreaterThan(0)
    expect(indoorRow('white-steel')).toBeGreaterThan(0)
  })
})
