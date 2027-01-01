import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import type { Campus, Floor } from './campus'
import ground from './campus-ground.json'
import { toHall, within } from './hallFrames'
import { planOf } from './hallMesh'
import data from './indoor-materials.json'
import { dressFloor, halls } from './indoorMaterials'
import { indoorColour, indoorRow, indoorTable, legendColour, materialOf, palette } from './indoorPalette'
import { mainFloorScene, venueFrame } from './mapFloors'
import { readDetails } from './roomAreas'

const read = (name: string) => readFileSync(new URL('./' + name, import.meta.url))
const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[1-4]-.*\.bin$/.test(name),
})
const frame = venueFrame('main', fitCampus(original))
const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }
const digest = (list: ArrayBufferView) =>
  createHash('sha256')
    .update(new Uint8Array(list.buffer, list.byteOffset, list.byteLength))
    .digest('hex')
function load(floor: Floor) {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith('assets/' + floor + '-'))!]
  const details = readDetails(
    read('floor-details-' + floor + '.bin'),
    createHash('sha256').update(tile).digest('hex'),
    [],
  )
  const drawing = { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details }
  return mainFloorScene(floor, drawing, directory, frame, false, { showRooms: true, framePassages: true })
}

describe('The inside in real materials', () => {
  it('has a colour for the light and the dark, and one drawing colour for one material', () => {
    for (const [name, { light, dark }] of Object.entries(palette))
      for (const hex of [light, dark]) expect(hex, name).toMatch(/^#[0-9a-f]{6}$/)
    const colours = Object.values(data.surfaces).flat()
    expect(new Set(colours).size).toBe(colours.length)
    for (const name of [...Object.keys(data.surfaces), ...data.roomFloors]) expect(palette).toHaveProperty(name)
    // Rows are bytes for the graphics card, and row 0 is plain. Each is a uniform, of which some phones have only 224.
    expect(indoorTable.length / 4).toBeLessThan(200)
    expect(indoorTable[0]).toBe(0)
  })

  it('says every material and where it comes from', () => {
    for (const { source } of Object.values(data.materials)) expect(source.length).toBeGreaterThan(5)
  })

  // The washrooms behind the Canfor Theatre had holes in their walls, and so had rooms on every floor.
  it.each(['1', '2', '3', '4'] as const)(
    'has the walls of Floor %s down to the floor of the rooms',
    (floor) => {
      const scene = load(floor)
      // The corners stay in their order, so the drawing's own colours tell the sides of its walls from the rest.
      const thin = ({ positions, indices, depth = 0 }: ReturnType<typeof load>) => {
        let count = 0
        for (let i = depth; i < indices.length; i += 3) {
          const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]]
          if (![0, 1].every((k) => scene.colours[3 * a + k] === 0xa3) || scene.colours[3 * a + 2] !== 0xa0) continue
          const heights = [a, b, c].map((v) => positions[3 * v + 2] / frame.metre)
          const run = Math.max(...heights) - Math.min(...heights)
          if (run > 0.004 && run < 0.015) count++
        }
        return count
      }
      expect(thin(scene)).toBeGreaterThan(2000)
      // One triangle on Floor 2 has no room beside it.
      expect(thin(dressFloor(scene, false))).toBeLessThan(2)
    },
    30_000,
  )

  it('keeps the colours of what it does not know, such as lockers, in the legend', () => {
    expect(materialOf(0xff8c1a)).toBeUndefined()
    expect(legendColour('#ff8c1a', false)).toBe('#ff8c1a')
  })

  it.each(['1', '2', '3', '4'] as const)('dresses Floor %s and leaves the simple drawing as it was', (floor) => {
    const scene = load(floor)
    const print = () => [scene.positions, scene.colours, scene.indices].map(digest)
    const before = print()
    const dressed = dressFloor(scene, false)
    expect(print()).toEqual(before)
    expect(scene.look).toBeUndefined()

    const { look, indices, common, plain, depth = 0 } = dressed
    expect(look!.kinds).toHaveLength(dressed.positions.length / 3)
    expect(indices.length).toBeLessThanOrEqual(scene.indices.length)
    expect(common).toBeGreaterThanOrEqual(depth)
    for (const end of [common, plain, indices.length]) expect(end % 3).toBe(0)
    expect(look!.halls).toBeDefined()

    // Rooms are floors now, with their names on them.
    const metre = frame.metre
    let lowered = 0
    for (const [id, area] of scene.rooms) {
      const now = dressed.rooms.get(id)!
      if (area.bottom === undefined || area.locker) expect(now).toBe(area)
      else {
        lowered++
        expect((area.height - now.height) / metre).toBeCloseTo(0.575, 3)
        expect(now.bottom).toBeUndefined()
      }
    }
    expect(lowered).toBeGreaterThan(100)
    expect(dressed.labels).toHaveLength(scene.labels.length)
  })

  it('gives nearly all of a floor a material', () => {
    const { look } = dressFloor(load('1'), true)
    const plain = look!.kinds.filter((kind) => kind === 0).length
    expect(plain / look!.kinds.length).toBeLessThan(0.05)
  })

  it('takes the pickets away where a railing is glass, and leaves the simple drawing its own', () => {
    const steel = (scene: ReturnType<typeof load>) => {
      const { look, indices } = dressFloor(scene, false)
      return [...indices].filter((v) => look!.kinds[v] === indoorRow('steel-rail')).length
    }
    const scene = load('2')
    const rails = halls.map(({ glassRails }) => glassRails)
    const less = steel(scene)
    try {
      for (const hall of halls) delete hall.glassRails
      expect(steel(scene)).toBeGreaterThan(less + 300)
    } finally {
      halls.forEach((hall, i) => rails[i] && (hall.glassRails = rails[i]))
    }
  })

  // As photographs show: ten steps to the landing at 1.7 m, then 19. The drawing has 33, with the landing at 2.27 m.
  it.each(['1', '2'] as const)(
    'has the 29 steps of stair 07-236 and its landing where they are, on Floor %s',
    (floor) => {
      const { look, positions, indices, depth = 0 } = dressFloor(load(floor), false)
      const hall = halls.find(({ id }) => id === 'stair-07-236')!
      const inPlan = planOf(frame)
      const rows = [indoorRow('rubber-tread'), indoorRow('rubber-riser')]
      /** From and to along the stair, at each height that something of it lies flat. */
      const flat = new Map<number, number[]>()
      for (let i = depth; i < indices.length; i += 3) {
        const face = [...indices.slice(i, i + 3)]
        if (!rows.includes(look!.kinds[face[0]])) continue
        const at = face.map((v) => toHall(hall, ...inPlan(positions[3 * v], positions[3 * v + 1])))
        if (!at.every((spot) => within(hall.extent, spot))) continue
        const heights = face.map((v) => positions[3 * v + 2] / frame.metre - ground.floor1)
        const along = at.map(([t]) => t)
        if (Math.max(...heights) - Math.min(...heights) > 0.004 || Math.max(...along) - Math.min(...along) < 0.01)
          continue
        const step = heights[0] < 1.7 ? heights[0] / 0.17 : 10 + ((heights[0] - 1.7) / 2.7) * 19
        // Floor 2 has the undersides of the steps too.
        if (Math.abs(step - Math.round(step)) > 0.05) continue
        flat.set(Math.round(step), [...(flat.get(Math.round(step)) ?? []), ...along])
      }
      const steps = [...flat].filter(([step]) => step > 0 && step < 29)
      expect(steps).toHaveLength(28)
      const deep = new Map(steps.map(([step, along]) => [step, Math.max(...along) - Math.min(...along)]))
      expect(Math.min(...flat.get(10)!)).toBeCloseTo(3.17, 1)
      expect(deep.get(10)).toBeGreaterThan(0.95)
      for (const [step, depth] of deep) if (step !== 10 && step !== 9) expect(depth, 'step ' + step).toBeLessThan(0.6)
    },
  )

  it('gives the Winter Garden its own stair', () => {
    const { look, colours } = dressFloor(load('1'), true)
    const at = look!.kinds.indexOf(indoorRow('stair-carpet'))
    expect(at).toBeGreaterThan(0)
    expect([...colours.slice(3 * at, 3 * at + 3)]).toEqual(indoorColour('stair-carpet', true))
  })
})
