import { describe, expect, it } from 'vitest'
import { barriersAt, faultSheets, faultsOf, leanOf, sheetCut, slopeOfTrace, slopeWords, type Fault } from './faults'
import { frameOf, type Point } from './geometry'
import type { LayerModel } from './layers'
import type { Site } from './sites'

const frame = frameOf([{ lon: -122, lat: 53, elevation: 0 } as Site], null)
const line = (properties = {}, type = 'LineString') => {
  const coordinates = [
    [-122, 53],
    [-122, 53.01],
    [-121.99, 53.01],
  ]
  return { geometry: { type, coordinates: type === 'LineString' ? coordinates : [coordinates] }, properties }
}
/** The line on the ground of a plane that dips to the east, over hills along a north-south valley side. */
const traceOf = (dip: number, relief: number): Point[] =>
  Array.from({ length: 81 }, (_, index) => {
    const south = index * 100
    const up = relief * Math.sin((south / 8000) * 4 * Math.PI)
    return [-up / Math.tan((dip * Math.PI) / 180), up, south]
  })

describe('faults as sloping sheets', () => {
  it('turns mapped lines into metres from the holes, upright where no slope is known', () => {
    const [fault] = faultsOf([line({}, 'MultiLineString'), { geometry: null, properties: null }], frame, null)
    expect(fault).toMatchObject({ name: '', slope: null })
    const [{ at: first }, { at: second }] = fault.pieces
    expect(first[1] - first[3]).toBeCloseTo(1112, -2)
    expect(second[2] - second[0]).toBeCloseTo(670, -2)
  })
  it('takes the name and slope a file gives', () => {
    const [fault] = faultsOf([line({ NAME: 'Main', Dip: '30', dip_azimuth: 90, fault_type: 'Thrust' })], frame, null)
    expect(fault).toMatchObject({ name: 'Main', kind: 'Thrust', slope: { dip: 30, toward: 90, how: 'given' } })
    expect(faultsOf([line({ dip: 30 })], frame, null)[0].slope).toBeNull()
    expect(faultsOf([line({ dip: 'steep', dip_azimuth: 90 })], frame, null)[0].slope).toBeNull()
  })
  it('moves sideways with depth', () => {
    const [east, south] = leanOf({ dip: 45, toward: 180, off: NaN, how: 'given' })
    expect([east, south]).toEqual([expect.closeTo(0), expect.closeTo(1)])
    const fault: Fault = {
      name: '',
      kind: '',
      slope: { dip: 45, toward: 90, off: NaN, how: 'given' },
      pieces: [{ at: [0, 0, 0, 100], up: 50 }],
    }
    const [moved] = barriersAt([fault], 20)
    expect(moved).toEqual([30, 0, 30, 100].map((value) => expect.closeTo(value)))
    expect(barriersAt([{ ...fault, slope: null }], 20)[0]).toEqual([0, 0, 0, 100])
  })
  it('reads the slope of a line that bends over hills', () => {
    const slope = slopeOfTrace(traceOf(30, 300))!
    expect(slope.dip).toBeCloseTo(30, 0)
    expect(slope.toward).toBeCloseTo(90, 0)
    expect(slope.off).toBeGreaterThan(1)
  })
  it('does not read a slope where the ground or the line says too little', () => {
    expect(slopeOfTrace(traceOf(30, 20))).toBeNull()
    expect(slopeOfTrace(traceOf(30, 0))).toBeNull()
    expect(slopeOfTrace(traceOf(30, 300).slice(0, 6))).toBeNull()
    expect(slopeOfTrace(traceOf(90, 600))).toMatchObject({ dip: 90 })
  })
  it('says the slope in words', () => {
    expect(slopeWords(null)).toBe('taken as upright')
    expect(slopeWords({ dip: 34.6, toward: 225, off: 6.2, how: 'trace' })).toBe('slopes 35° ± 6° to the south-west')
    expect(slopeWords({ dip: 40, toward: 350, off: NaN, how: 'given' })).toBe('slopes 40° to the north')
  })
})

describe('drawing faults', () => {
  const flat = (up: number) => new Float32Array(121).fill(up)
  const model = {
    east: 0,
    south: 0,
    step: 10,
    columns: 11,
    rows: 11,
    layers: [{ name: 'Bed', top: flat(100), base: flat(40) }],
  } as unknown as LayerModel
  const fault: Fault = {
    name: 'A',
    kind: '',
    slope: { dip: 45, toward: 90, off: NaN, how: 'given' },
    pieces: [{ at: [20, -50, 20, 150], up: 100 }],
  }
  it('runs a sheet from the ground to the lowest of the model, only where the model is', () => {
    const [{ corners }] = faultSheets(model, [fault])
    for (let at = 0; at < corners.length; at += 12) {
      expect([corners[at], corners[at + 1]]).toEqual([20, 100])
      expect([corners[at + 6], corners[at + 7]]).toEqual([expect.closeTo(80), 40])
      expect(corners[at + 2]).toBeGreaterThanOrEqual(-10)
      expect(corners[at + 5]).toBeLessThanOrEqual(110)
    }
    expect(faultSheets(model, [{ ...fault, pieces: [{ at: [9000, 0, 9000, 90], up: 100 }] }])).toEqual([])
    expect(faultSheets({ ...model, layers: [] }, [fault])).toEqual([])
  })
  it('is a sloping line in a slice', () => {
    const [sheet] = faultSheets(model, [fault])
    const cut = sheetCut(sheet, { bearing: 90, offset: 0, width: 10, through: [50, 0, 52] })
    expect(cut).toEqual([20, 100, 52, 80, 40, 52].map((value) => expect.closeTo(value)))
  })
})
