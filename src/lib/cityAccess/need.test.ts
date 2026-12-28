import { describe, expect, it } from 'vitest'
import { needOf, peopleByArea, peopleByReason } from './need'
import { UNREACHED, type CityAccess, type Service } from './types'

const service = (id: string, walk: number[], extra: Partial<Service> = {}): Service => ({
  id,
  label: id,
  noun: id,
  standard: 20,
  window: 'offpeak',
  who: 'everyone',
  places: [],
  times: { walk, bus: walk, busBest: walk, calm: walk, ride: walk, km: walk.map(() => 30) },
  ...extra,
})
const city = {
  built: { walkKmh: 4.5 },
  blocks: { people: [100, 50, 10], elementary: [10, 5, 1], secondary: [6, 3, 0], area: ['Hart', 'Hart', 'Bowl'] },
  services: [
    service('shop', [10, 30, 10], { everyday: true }),
    service('doctor', [15, 10, UNREACHED], { everyday: true }),
    service('school', [30, 10, 10], { who: 'elementary', standard: 15 }),
  ],
} as unknown as CityAccess
const walking = { walk: true, bus: false, cycle: false }

describe('needOf', () => {
  it('takes the slowest of the everyday services', () => {
    const need = needOf(city, 'everyday', walking)
    expect(need.minutes).toEqual([15, 30, Infinity])
    expect(need.reason).toEqual(['met', 'far', 'far'])
    expect(need.people).toEqual([100, 50, 10])
  })
  it('counts children for a school, and falls back to every day for an unknown name', () => {
    expect(needOf(city, 'school', walking)).toMatchObject({ people: [10, 5, 1], standard: 15, minutes: [30, 10, 10] })
    expect(needOf(city, 'nonsense', walking).id).toBe('everyday')
  })
})

describe('totals', () => {
  const need = needOf(city, 'everyday', walking)
  it('adds people up by reason', () => {
    expect(peopleByReason(need)).toEqual([
      { reason: 'met', people: 100 },
      { reason: 'far', people: 60 },
    ])
  })
  it('adds people up by neighbourhood', () => {
    expect(peopleByArea(need, city.blocks.area)).toEqual([
      { area: 'Hart', missing: 50, people: 150 },
      { area: 'Bowl', missing: 10, people: 10 },
    ])
  })
})
