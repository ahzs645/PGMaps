import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { AsyncResult } from 'effect/reactivity'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { fitCampus, original } from '../alignment'
import type { Campus, Floor } from '../campus'
import { campusShells } from '../closedBuildings'
import { withOutsideNow } from '../floorOutside'
import { dressFloor, dressFloorSteps } from '../indoorMaterials'
import { exteriorWalls, mainFloorScene, venueFrame, type FloorScene } from '../mapFloors'
import { outsideOf } from '../outsideGroups'
import { readDetails } from '../roomAreas'
import { mainFloorAtom, type FloorAsk } from './mainFloor'

const read = (name: string) => readFileSync(new URL('../' + name, import.meta.url))
const tiles = unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
  filter: ({ name }) => /^assets\/[24]-.*\.bin$/.test(name),
})
const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }
const frame = venueFrame('main', fitCampus(original))
const doors = { showRooms: false, framePassages: false }
function ask(level: Floor, dress?: FloorAsk['dress']): FloorAsk {
  const tile = tiles[Object.keys(tiles).find((path) => path.startsWith(`assets/${level}-`))!]
  const sha = createHash('sha256').update(tile).digest('hex')
  const drawing = {
    ...decodeOpenIndoorDrawing(gunzipSync(tile)),
    details: readDetails(read(`floor-details-${level}.bin`), sha, []),
  }
  return { level, drawing, directory, frame, dark: false, doors, vestibuleMode: 'plan', dress }
}
const digest = ({ positions, colours, indices }: FloorScene, walls: Float32Array) =>
  [positions, colours, indices, walls].map((list) =>
    createHash('sha256')
      .update(new Uint8Array(list.buffer, list.byteOffset, list.byteLength))
      .digest('hex'),
  )

describe('a floor worked out in slices', () => {
  it.each([true, false])('is the one worked out in one go (real materials: %s)', async (real) => {
    const { level, drawing, ...rest } = ask('4', real ? dressFloorSteps : undefined)
    const registry = testRegistry()
    registry.mount(mainFloorAtom)
    registry.set(mainFloorAtom, { level, drawing, ...rest })
    const built = await settledValue(registry, mainFloorAtom)
    const shells = campusShells.main
    const now = withOutsideNow(drawing, level, shells, outsideOf('main'), real ? 'real' : 'simple', true)
    const plain = mainFloorScene(level, now.drawing, directory, frame, false, doors, 'plan', now.own)
    const scene = real ? dressFloor(plain, false) : plain
    expect(built.level).toBe('4')
    expect(digest(built.scene, built.walls)).toEqual(digest(scene, exteriorWalls(shells, frame, level, scene)))
  })

  it('pauses often enough for a phone to move the map meanwhile', () => {
    const { level, drawing } = ask('2')
    const plain = mainFloorScene(level, drawing, directory, frame, false, doors)
    const steps = dressFloorSteps(plain, false)
    let pauses = 0
    while (!steps.next().done) pauses++
    expect(pauses).toBeGreaterThan(100)
  })

  it('gives the floor that was asked for last, and stops the one before it', async () => {
    const registry = testRegistry()
    const levels: Floor[] = []
    registry.subscribe(mainFloorAtom, (result) => {
      if (AsyncResult.isSuccess(result) && !result.waiting) levels.push(result.value.level)
    })
    registry.set(mainFloorAtom, ask('2', dressFloorSteps))
    await new Promise((done) => setTimeout(done, 20))
    registry.set(mainFloorAtom, ask('4', dressFloorSteps))
    await settledValue(registry, mainFloorAtom)
    await new Promise((done) => setTimeout(done, 200))
    expect(levels).toEqual(['4'])
  })
})
