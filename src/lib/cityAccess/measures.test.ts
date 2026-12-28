import { describe, expect, it } from 'vitest'
import { bestMinutes, concentration, mainReason, shortfall, type Modes } from './measures'
import { UNREACHED, type ServiceTimes } from './types'

const all: Modes = { walk: true, bus: true, cycle: true }
const times = (values: Partial<Record<keyof ServiceTimes, number>>): ServiceTimes =>
  Object.fromEntries(
    Object.entries({ walk: 60, bus: 50, busBest: 40, calm: 45, ride: 35, km: 4, ...values }).map(([key, value]) => [
      key,
      [value],
    ]),
  ) as ServiceTimes
const reason = (values: Parameters<typeof times>[0], modes = all) => mainReason(times(values), 0, 20, modes, 4.5)

describe('bestMinutes', () => {
  it('takes the quickest way that counts', () => {
    expect(bestMinutes(times({}), 0, all)).toBe(45)
    expect(bestMinutes(times({}), 0, { ...all, cycle: false })).toBe(50)
    expect(bestMinutes(times({ walk: UNREACHED, bus: UNREACHED, calm: UNREACHED }), 0, all)).toBe(Infinity)
  })
})

describe('mainReason', () => {
  it('names the smallest change that would have been enough', () => {
    expect(reason({ calm: 20 })).toBe('met')
    expect(reason({ km: 1 })).toBe('walk-link')
    expect(reason({ ride: 18, busBest: 15 })).toBe('calm-route')
    expect(reason({ busBest: 18 })).toBe('bus-wait')
    expect(reason({ km: 3.9 })).toBe('bus-route')
    expect(reason({ km: 9 })).toBe('far')
  })
  it('does not suggest a way that is switched off', () => {
    expect(reason({ ride: 18 }, { ...all, cycle: false })).toBe('bus-route')
    expect(reason({ busBest: 18 }, { walk: true, bus: false, cycle: false })).toBe('far')
  })
  it('sets aside a block no street reaches', () => {
    expect(reason({ walk: UNREACHED, bus: UNREACHED, busBest: UNREACHED, calm: UNREACHED, ride: UNREACHED })).toBe(
      'no-street',
    )
  })
})

describe('shortfall', () => {
  it('counts who misses the standard and by how much', () => {
    expect(shortfall([10, 30, Infinity], [100, 50, 50], 20, 60)).toEqual({
      people: 200,
      missing: 100,
      rate: 0.5,
      depth: (50 * 10 + 50 * 40) / 20 / 200,
      minutesOver: 25,
    })
  })
})

describe('concentration', () => {
  const fifths = [1, 2, 3, 4, 5]
  const people = [10, 10, 10, 10, 10]
  it('is negative when the problem falls on the most deprived', () => {
    expect(concentration([0, 0, 0, 0, 1], people, fifths)).toBeCloseTo(-0.8)
    expect(concentration([1, 0, 0, 0, 0], people, fifths)).toBeCloseTo(0.8)
    expect(concentration([1, 1, 1, 1, 1], people, fifths)).toBeCloseTo(0)
  })
  it('has nothing to say when nobody misses out, and leaves out unranked areas', () => {
    expect(concentration([0, 0, 0, 0, 0], people, fifths)).toBeNull()
    expect(concentration([1, 1], [10, 10], [0, 5])).toBeCloseTo(0)
  })
})
