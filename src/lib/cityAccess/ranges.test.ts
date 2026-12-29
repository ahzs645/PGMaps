import { describe, expect, it } from 'vitest'
import { rangeOf, rangesOver } from './ranges'
import type { CityAccess, ServiceTimes } from './types'

const times = (walk: number[], bus: number[]): ServiceTimes => ({
  walk,
  bus,
  busBest: bus,
  calm: [99, 99],
  ride: [99, 99],
  km: [1, 1],
})
const usual = times([10, 40], [10, 30])

describe('ranges of a share', () => {
  it('gives the least and most over the runs, the usual one among them', () => {
    const city = {
      built: { limitMinutes: 90, walkKmh: 4.5, winterWalkKmh: 4 },
      blocks: { people: [30, 70], elementary: [0, 0], secondary: [0, 0] },
      services: [{ id: 'shop', standard: 20, who: 'everyone', times: { usual, winter: usual } }],
      ranges: { usual: {}, winter: {} },
    } as unknown as CityAccess
    city.ranges.usual = rangesOver(city, ['shop'], 'usual', [[times([25, 50], [25, 15])], [times([10, 40], [10, 19])]])
    expect(rangeOf(city, 'shop', { walk: true, bus: true, cycle: false }, 'usual')).toEqual([0.3, 1])
    expect(rangeOf(city, 'shop', { walk: true, bus: false, cycle: true }, 'usual')).toEqual([0, 0.3])
  })
})
