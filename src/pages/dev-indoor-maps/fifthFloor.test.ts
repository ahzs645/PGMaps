import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { fifthFloorScene, registerFifth } from './fifthFloor'
import { readDrawing } from './interiorDrawing'
import { storeyElevation, storeyName, storeysOf, venueFrame, venueOf } from './mapFloors'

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
  it('keeps the two wings apart, drawing every doorway and only two sets of flat stair marks', () => {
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
    expect(flat).toEqual(['08-S501', '10-S501'])
    for (const marks of [floor.stairs, floor.treads]) {
      const marked = new Set<string>()
      for (let i = 0; i < marks.length; i += 3) {
        const distance = ({ at: [x, z] }: (typeof wells)[number]) => Math.hypot(x - marks[i], z - marks[i + 2])
        marked.add(wells.reduce((a, b) => (distance(a) < distance(b) ? a : b)).number)
      }
      expect([...marked]).toEqual(flat)
    }
  })
  it('spans both measured elevations and treats every name as a caption', () => {
    const scene = fifthFloorScene(registered, frame, false, doors)
    const heights = scene.positions.filter((_, i) => i % 3 === 2)
    expect(Math.min(...heights) / frame.metre).toBeCloseTo(storeyElevation('4'), 2)
    expect(Math.max(...heights) / frame.metre).toBeCloseTo(storeyElevation('5') + 0.6, 2)
    expect(scene.labels.every((l) => l.caption)).toBe(true)
    expect(scene.labels.filter((l) => l.text.endsWith('Plan only'))).toHaveLength(2)
    expect(scene.rooms.size).toBe(0)
    expect(scene.lifts).toHaveLength(0)
    expect(scene.positions.length).toBe(scene.colours.length)
    expect(scene.indices.length).toBe(scene.depthOrder.length)
    expect(scene.positions.every(Number.isFinite)).toBe(true)
    const lower = {
      ...scene,
      storey: '4' as const,
      lifts: [{ name: 'Lift 04', uncertain: false, at: frame.put(-28, -18, storeyElevation('4')) }],
    }
    const comparison = fifthFloorScene(registered, frame, false, doors, lower)
    expect(comparison.labels.at(-1)).toMatchObject({ caption: true, text: 'Lift · Floor 4', at: lower.lifts[0].at })
    expect(comparison.lifts).toHaveLength(0)
    expect(comparison.indices[scene.common]).toBe(scene.positions.length / 3)
    expect(comparison.positions.length).toBe(comparison.common * 3)
  })
})
