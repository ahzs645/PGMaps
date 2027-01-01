import { describe, expect, it } from 'vitest'
import { LOCKER, lockerFaces, lockersAcross, type LockerBank, type LockerFace } from './lockers'

const bank: LockerBank = {
  line: [
    [0, 0],
    [6.1, 0],
  ],
  toward: [3, 2],
  foot: 5,
}
const of = (faces: LockerFace[], part: LockerFace['part']) => faces.filter((face) => face.part === part)
const range = (faces: LockerFace[], k: number) => {
  const all = faces.flatMap(({ corners }) => corners.map((corner) => corner[k]))
  return [Math.min(...all), Math.max(...all)]
}

describe('a bank of lockers', () => {
  it('has as many doors of the usual width as fit, or as many as it is told', () => {
    expect(lockersAcross(bank)).toBe(20)
    expect(lockersAcross({ ...bank, across: 12 })).toBe(12)
    expect(of(lockerFaces(bank, true), 'door')).toHaveLength(40)
    expect(of(lockerFaces({ ...bank, across: 3, tiers: 5 }, true), 'door')).toHaveLength(15)
  })
  it('stands on its line with its doors to the place in front, whichever way the line runs', () => {
    for (const line of [bank.line, [...bank.line].reverse()])
      for (const side of [1, -1]) {
        const faces = lockerFaces({ ...bank, line, toward: [3, 2 * side] })
        expect(range(of(faces, 'case'), 0)).toEqual([0, 6.1].map((v) => expect.closeTo(v, 6)))
        const [near, far] = range(faces, 1)
          .map(Math.abs)
          .sort((a, b) => a - b)
        expect(near).toBeCloseTo(0, 6)
        expect(far).toBeCloseTo(LOCKER.depth, 1)
        expect(range(faces, 2)).toEqual([5, 5 + LOCKER.height].map((v) => expect.closeTo(v, 6)))
        for (const { normal } of of(lockerFaces({ ...bank, line, toward: [3, 2 * side] }, true), 'door'))
          expect(normal[1]).toBeCloseTo(side, 6)
      }
  })
  it('can stand on its middle', () => {
    const [low, high] = range(of(lockerFaces({ ...bank, on: 'middle', depth: 0.3 }), 'door'), 1)
    expect(low).toBeLessThan(0.15)
    expect(high).toBeCloseTo(0.15, 6)
    expect(range(of(lockerFaces({ ...bank, on: 'middle', depth: 0.3 }), 'case'), 1)[0]).toBeCloseTo(-0.15, 6)
  })
  it('has its latches at the side that opens', () => {
    const one = {
      ...bank,
      line: [
        [0, 0],
        [0.305, 0],
      ],
      tiers: 1,
    }
    expect(range(of(lockerFaces(one), 'latch'), 0)[1]).toBeLessThan(0.15)
    expect(range(of(lockerFaces({ ...one, latch: 'end' }), 'latch'), 0)[0]).toBeGreaterThan(0.15)
    expect(of(lockerFaces({ ...one, latch: 'none' }), 'latch')).toHaveLength(0)
  })
  it('keeps its latches within its doors, however small these are', () => {
    const small = { ...bank, across: 40, tiers: 8 }
    const [doors, latches] = (['door', 'latch'] as const).map((part) => of(lockerFaces(small, true), part))
    doors.forEach((door, i) => {
      for (const k of [0, 2]) {
        expect(range([latches[i]], k)[0]).toBeGreaterThan(range([door], k)[0])
        expect(range([latches[i]], k)[1]).toBeLessThan(range([door], k)[1])
      }
    })
  })
  it('is flat, with every face looking out of it', () => {
    const middle = [3.05, 0.15, 5.9]
    for (const { corners, normal, part } of lockerFaces({ ...bank, across: 1, tiers: 1 })) {
      const [a, b, c] = corners
      const [u, v] = [b, c].map((p) => p.map((value, k) => value - a[k]))
      expect(Math.abs(u.reduce((sum, value, k) => sum + value * normal[k], 0))).toBeLessThan(1e-9)
      expect(Math.abs(v.reduce((sum, value, k) => sum + value * normal[k], 0))).toBeLessThan(1e-9)
      if (part === 'case') expect(a.reduce((s, value, k) => s + (value - middle[k]) * normal[k], 0)).toBeGreaterThan(0)
    }
  })
})
