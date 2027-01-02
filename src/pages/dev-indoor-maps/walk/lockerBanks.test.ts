import { describe, expect, it } from 'vitest'
import { lockerFaces, lockersAcross } from '@/lib/lockers/lockers'
import { hallFaces, fromHall } from '../hallFrames'
import ground from '../campus-ground.json'
import { stands } from '../hallMesh'
import { halls } from '../indoorMaterials'
import { storeyElevation } from '../mapFloors'
import { indoorRow } from '../indoorPalette'
import banks from '../locker-banks.json'
import { collector } from './indoorFaces'
import { addLockers, lockersOn } from './lockerBanks'

describe('the lockers of Floor 1 in the first-person view', () => {
  it('are all there, each with its doors to the hallway', () => {
    expect(lockersOn('1')).toHaveLength(banks.length)
    expect(lockersOn('3')).toEqual([])
    for (const { a, b, range } of banks) {
      const bank = lockersOn('1').find(({ line }) => line[0] === a)!
      const [from, to] = range.split('–').map(Number)
      expect(2 * lockersAcross(bank), range).toBe(to - from + 1)
      const doors = lockerFaces({ ...bank, foot: 0 }, true).filter(({ part }) => part === 'door')
      expect(doors, range).toHaveLength(to - from + 1)
      for (const { normal } of doors)
        expect(normal[0] * (bank.toward[0] - a[0]) + normal[1] * (bank.toward[1] - a[1]), range).toBeGreaterThan(0)
      expect(Math.hypot(b[0] - a[0], b[1] - a[1]) / lockersAcross(bank), range).toBeGreaterThan(0.24)
    }
  })
  it('are teal in the Library, as its photograph shows, and orange by the theatres, as on the map', () => {
    const tints = (building: string) => {
      const faces = collector('main', 0, false)
      const near = lockersOn('1').filter((bank) => bank.building === building)
      addLockers(faces, '1', (x, z) =>
        near.some(({ line: [a, b] }) => Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - z) < 0.01) ? 0 : NaN,
      )
      return [...faces.parts({})[0].colours].slice(0, 3)
    }
    const [[red, green], [other, less]] = [tints('05'), tints('07')]
    expect(green).toBeGreaterThan(red)
    expect(other).toBeGreaterThan(less)
  })
  it('stand on the slab, 1.83 m high, and not where there is none', () => {
    const faces = collector('main', 0, false)
    addLockers(faces, '1', (x) => (x > 40 ? NaN : 2))
    const [part, ...rest] = faces.parts({})
    expect([part.id, rest.length]).toEqual(['halls', 0])
    const heights = [...part.positions].filter((_, i) => i % 3 === 1)
    expect(Math.min(...heights)).toBeCloseTo(2, 3)
    expect(Math.max(...heights)).toBeCloseTo(3.83, 3)
  })
})

describe('the teal lockers on Floor 3 of Building 06', () => {
  const hall = halls.find(({ id }) => id === 'hallways-06')!
  const own = { ...hall, parts: hall.parts.filter(({ shape }) => shape === 'lockers') }
  it('are forty, on Floor 3 only, in their own colours', () => {
    expect(hallFaces(own, '2')).toEqual([])
    const faces = hallFaces(own, '3')
    const count = (material: string) => faces.filter((face) => face.material === material).length
    // Each with its front and its four edges.
    expect([count('teal-locker'), count('latch-steel'), count('black-steel')]).toEqual([200, 200, 5])
    for (const material of new Set(faces.map((face) => face.material))) expect(indoorRow(material)).toBeGreaterThan(0)
  })
  it('show on the map, where Building 06 is higher than the rest of its storey', () => {
    expect(hall.foot!['3']).toBe(9.16)
    expect(stands(hallFaces(own, '3'), hall.foot!['3'])).toBe(true)
    // The map takes what stands 1.7 m over the storey for a ceiling.
    expect(stands(hallFaces(own, '3'), storeyElevation('3') - ground.floor1)).toBe(false)
  })
  it('stand on the carpet with their doors to the hallway', () => {
    const doors = hallFaces(own, '3').filter(({ material }) => material === 'teal-locker')
    const heights = doors.flatMap(({ corners }) => corners.map(([, , h]) => h))
    expect(Math.min(...heights)).toBeGreaterThan(9.16)
    expect(Math.max(...heights)).toBeLessThan(9.16 + 1.83)
    // The mark that says "Lockers" on the map stands before them.
    const [x, z] = fromHall(hall, -7, -8.2)
    expect(Math.hypot(x + 18.2, z - 128)).toBeLessThan(3)
  })
})
