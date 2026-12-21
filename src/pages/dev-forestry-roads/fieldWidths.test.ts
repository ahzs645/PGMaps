import { describe, expect, it } from 'vitest'
import { classesForWidth, distanceToLineM, fieldWidthsNear, fieldWidthText } from './fieldWidths'
import type { ProvincialFieldWidth } from './provincialStreamData'
import type { Coordinate } from './types'

const record = (
  id: string,
  coordinate: Coordinate,
  patch: Partial<ProvincialFieldWidth> = {},
): ProvincialFieldWidth => ({
  dataset: 'fdis',
  id,
  recordId: null,
  coordinate,
  widthM: 2,
  measuredOn: '2002-09-23',
  visibleChannel: true,
  intermittent: false,
  gradientPercent: 3.5,
  fishObserved: null,
  locationConfident: null,
  ...patch,
})

// A stream running east along 54° N.
const line: Coordinate[] = [
  [-122.8, 54],
  [-122.79, 54],
]
const north = (m: number): Coordinate => [-122.795, 54 + m / 111_195]

describe('field widths', () => {
  it('measures the distance from a point to the line', () => {
    expect(distanceToLineM(north(100), line)).toBeCloseTo(100, 0)
    // Past the end: to the end point.
    const east = 200 / (111_195 * Math.cos((54 * Math.PI) / 180))
    expect(distanceToLineM([-122.79 + east, 54], line)).toBeCloseTo(200, 0)
  })

  it('lists records within 150 m, nearest first, with the class on each fish outcome', () => {
    const near = fieldWidthsNear(line, [
      record('1', north(120), { widthM: 6 }),
      record('2', north(20), { widthM: 1.2 }),
      record('3', north(400)),
    ])
    expect(near.map((n) => n.width.id)).toEqual(['2', '1'])
    expect(near[0].classes).toEqual({ ifFishOrWatershed: 'S4', ifNeither: 'S6' })
    expect(near[1].classes).toEqual({ ifFishOrWatershed: 'S2', ifNeither: 'S5' })
  })

  it('gives no class where no width was measured', () => {
    expect(classesForWidth(null)).toBeNull()
    const [noChannel] = fieldWidthsNear(line, [record('4', north(10), { widthM: null, visibleChannel: false })])
    expect(noChannel.classes).toBeNull()
    expect(fieldWidthText(noChannel)).toMatch(/no visible channel/)
  })

  it('names what a PSCIS record measured', () => {
    const [culvert] = fieldWidthsNear(line, [
      record('5', north(38), {
        dataset: 'pscis',
        widthM: 0.45,
        measuredOn: '2010-09-24',
        visibleChannel: null,
        intermittent: null,
        gradientPercent: null,
        fishObserved: true,
        locationConfident: true,
      }),
    ])
    expect(fieldWidthText(culvert)).toBe(
      'PSCIS culvert assessment 2010-09-24 · 0.45 m downstream of the culvert · 38 m off the line · crew saw fish',
    )
  })
})
