import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { fifthFloorScene, registerFifth } from './fifthFloor'
import { readDrawing } from './interiorDrawing'
import { floorPaint, storeyElevation, storeyName, storeysOf, venueFrame, venueOf } from './mapFloors'

const read = (name: string) => JSON.parse(gunzipSync(readFileSync(new URL('./' + name, import.meta.url))).toString())
const plans = readDrawing(read('fifth-plans.bin'))
const registered = registerFifth(plans, read('fifth-stairs.bin'))
const frame = venueFrame('main', fitCampus(original))
const doors = { showRooms: true, framePassages: true }

describe('Floor 5 campus comparison', () => {
  it('offers the extra storey only on the main map when enabled', () => {
    expect(storeysOf('main', ['1', '4'])).toEqual(['4', '1'])
    expect(storeysOf('main', ['1', '4'], true)).toEqual(['5', '4', '1'])
    expect(storeysOf('14', ['4'], true)).toEqual(storeysOf('14', ['4']))
    expect(storeyName('5')).toBe('Floor 5')
    expect(venueOf('5')).toBe('main')
    expect(storeyElevation('5') - storeyElevation('4')).toBeCloseTo(3)
  })
  it('keeps the two wings apart, drawing every doorway and replacing all five sets of flat stair marks', () => {
    const { floor } = registered
    expect(floor.doors).toHaveLength(15 * 18)
    expect(floor.rooms).toHaveLength(11)
    const wells = floor.rooms.filter((r) => r.name === 'Stair')
    expect(wells).toHaveLength(5)
    const centres = [
      [-40.531, -56.045],
      [4.443, -60.217],
      [-11.313, -108.044],
      [-22.608, -149.409],
      [44.42, -155.826],
    ]
    wells.forEach(({ at: [x, z] }, i) => expect(Math.hypot(x - centres[i][0], z - centres[i][1])).toBeLessThan(2))
    const flat = floor.regions.map(({ room }) => floor.rooms[room].number).filter((id) => id.includes('-S'))
    expect(flat).toEqual([])
    expect(floor.stairs).toEqual([])
    expect(floor.treads).toEqual([])
    expect(registered.flights.map((f) => f.number).sort()).toEqual(wells.map((well) => well.number).sort())
    expect(
      registered.flights
        .filter((f) => f.inferred)
        .map((f) => f.number)
        .sort(),
    ).toEqual(['08-S501', '10-S501'])
  })
  it('rejects the old flat or incomplete comparison packet', () => {
    expect(() => registerFifth(plans, { stairs: registered.flights.filter((f) => !f.inferred) })).toThrow(
      /Floor 5 stair/,
    )
    const stairs = registered.flights.map((f) => ({ ...f, boundary: [] }))
    expect(() => registerFifth(plans, { stairs })).toThrow(/Floor 5 stair/)
  })
  it('spans both measured elevations and treats every name as a caption', () => {
    const scene = fifthFloorScene(registered, frame, false, doors)
    const heights = scene.positions.filter((_, i) => i % 3 === 2)
    expect(Math.min(...heights) / frame.metre).toBeCloseTo(storeyElevation('4'), 2)
    expect(Math.max(...heights) / frame.metre).toBeCloseTo(storeyElevation('5') + 0.6, 2)
    expect(scene.labels.every((l) => l.caption)).toBe(true)
    expect(scene.labels.filter((l) => l.text.endsWith('Estimated'))).toHaveLength(2)
    expect(scene.rooms.size).toBe(0)
    expect(scene.lifts).toHaveLength(0)
    expect(scene.positions.length).toBe(scene.colours.length)
    expect(scene.indices.length).toBe(scene.depthOrder.length)
    expect(scene.positions.every(Number.isFinite)).toBe(true)
  })
  it.each([true, false])(
    'removes duplicate rises while preserving Floor 4 colours and lift references (dark %s)',
    (dark) => {
      const scene = fifthFloorScene(registered, frame, dark, doors)
      const deck = storeyElevation('4')
      const triangle = (x: number, z: number, y: number) => [
        ...frame.put(x, z, y),
        ...frame.put(x + 0.05, z, y),
        ...frame.put(x, z + 0.05, y),
      ]
      const paint = (colour: number[]) => [...colour, ...colour, ...colour]
      const stair = paint([0xbd, 0xd5, 0xc9])
      const wall = paint([0xa3, 0xa3, 0xa0])
      const lower = {
        ...scene,
        positions: Float32Array.from([
          ...triangle(44.1, -153.22, deck + 1.65),
          ...triangle(44.1, -153.22, deck + 0.025),
          ...triangle(44.1, -153.22, deck - 1.5),
          ...triangle(50, -160, deck + 0.6),
          ...triangle(44.1, -153.22, deck + 0.6),
        ]),
        ...floorPaint(Uint8Array.from([...stair, ...stair, ...stair, ...stair, ...wall]), dark),
        indices: Uint32Array.from({ length: 15 }, (_, i) => i),
        common: 15,
        plain: 15,
        storey: '4' as const,
        lifts: [{ name: 'Lift 04', uncertain: false, at: frame.put(-28, -18, storeyElevation('4')) }],
      }
      const comparison = fifthFloorScene(registered, frame, dark, doors, lower)
      expect(comparison.labels.at(-1)).toMatchObject({ caption: true, text: 'Lift · Floor 4', at: lower.lifts[0].at })
      expect(comparison.lifts).toHaveLength(0)
      expect(comparison.indices.slice(scene.common)).toEqual(lower.indices.slice(3).map((i) => i + scene.common))
      expect(comparison.common).toBe(scene.common + 12)
      expect(comparison.plain).toBe(comparison.indices.length)
      expect(comparison.colours.slice(scene.colours.length)).toEqual(lower.colours)
    },
  )
})
