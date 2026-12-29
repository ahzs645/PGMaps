import { describe, expect, it } from 'vitest'
import {
  decodeAccessCode,
  downstreamText,
  measureAlong,
  nearestBcfishpassReading,
  parseBcfishpassSegment,
  parseFishAccessGroup,
  provincialReading,
  streamReadPoint,
} from './fishAccess'
import { LIVE_SEGMENT } from './fishAccessFixture'
import type { Coordinate } from './types'

const ON_LINE: Coordinate = [-122.7832, 53.9266]

describe('bcfishpass segments', () => {
  it('reads access, barriers and species from one segment', () => {
    const s = parseBcfishpassSegment(LIVE_SEGMENT)!
    const access = Object.fromEntries(s.reading.groups.map((g) => [g.key, g.access]))
    expect(access).toMatchObject({
      salmon: 'barrier-downstream',
      co: 'accessible',
      sk: 'observed',
      st: 'not-modelled',
      wct: 'not-modelled',
    })
    expect(s.reading).toMatchObject({
      humanBarriersDownstream: 2,
      hydroDamDownstream: true,
      observedUpstream: ['CO', 'RB'],
      channelWidthM: 1.18,
      blueLineKey: 356339599,
      watershedGroup: 'LCHL',
    })
    expect(downstreamText({ ...s.reading, distanceM: 0, changeWithinM: null })).toBe(
      'Downstream: 2 human-made barriers (crossings or dams), a hydro dam.',
    )
  })

  it('refuses a segment without a line, a blue line or a measure', () => {
    expect(parseBcfishpassSegment({ ...LIVE_SEGMENT, geometry: null })).toBeNull()
    expect(
      parseBcfishpassSegment({ ...LIVE_SEGMENT, properties: { ...LIVE_SEGMENT.properties, blue_line_key: null } }),
    ).toBeNull()
  })

  it('takes the nearest segment within reach, on the stream’s own blue line', () => {
    const s = parseBcfishpassSegment(LIVE_SEGMENT)!
    expect(nearestBcfishpassReading(ON_LINE, [s])?.distanceM).toBeLessThan(5)
    expect(nearestBcfishpassReading(ON_LINE, [s], 1)).toBeNull()
    expect(nearestBcfishpassReading([-122.79, 53.93], [s])).toBeNull()
  })
})

describe('the provincial model’s compact copy', () => {
  const group = parseFishAccessGroup({ '356339599': [0, 2 | (2 << 2), 120, 1 | (1 << 2) | 16, 400, 0] })

  it('decodes a code’s access and flags', () => {
    expect(decodeAccessCode(3 | (2 << 2) | 32 | 128)).toEqual({
      salmon: 'observed',
      steelhead: 'accessible',
      humanBarrierDownstream: false,
      damDownstream: true,
      hydroDamDownstream: false,
      remediatedDownstream: true,
    })
  })

  it('answers with the code holding at the measure', () => {
    const at = (m: number) => provincialReading(group, 'LCHL', 356339599, m)
    expect(at(50)?.groups.map((g) => g.access)).toEqual(['accessible', 'accessible'])
    expect(at(120)?.groups.map((g) => g.access)).toEqual(['barrier-downstream', 'barrier-downstream'])
    expect(at(130)?.humanBarrierDownstream).toBe(true)
    expect(at(130)?.changeWithinM).toBe(10)
    expect(at(1000)?.groups.map((g) => g.access)).toEqual(['not-modelled', 'not-modelled'])
    expect(provincialReading(group, 'LCHL', 1, 50)).toBeNull()
  })

  it('has no answer below a line’s first breakpoint (its lower part is in another group)', () => {
    const upper = parseFishAccessGroup({ '7': [5000, 10] })
    expect(provincialReading(upper, 'X', 7, 4000)).toBeNull()
    expect(provincialReading(upper, 'X', 7, 5000)?.groups[0].access).toBe('accessible')
  })

  it('refuses a file that is not breakpoints', () => {
    expect(() => parseFishAccessGroup([])).toThrow()
    expect(() => parseFishAccessGroup({ x: [0, 1] })).toThrow()
    expect(() => parseFishAccessGroup({ '1': [0, 1, 0, 2] })).toThrow()
    expect(() => parseFishAccessGroup({ '1': [0, 256] })).toThrow()
    expect(() => parseFishAccessGroup({ '1': [0] })).toThrow()
  })
})

describe('a point’s route measure', () => {
  it('adds the distance along the line from its downstream end', () => {
    // Two 1 km legs east then north at the equator.
    const line: Coordinate[] = [
      [0, 0],
      [0.008993, 0],
      [0.008993, 0.008993],
    ]
    expect(measureAlong(line, 100, [0.0045, 0.0001])).toBeCloseTo(600, -1)
    expect(measureAlong(line, 100, [0.009, 0.0045])).toBeCloseTo(1600, -1)
    expect(measureAlong(line, 100, [-0.001, 0])).toBe(100)
  })
})

describe('streamReadPoint', () => {
  it('reads a two-vertex line at its middle, not at its upstream end', () => {
    expect(
      streamReadPoint([
        [-122.7, 53.9],
        [-122.6, 54.1],
      ]),
    ).toEqual([-122.65, 54])
  })
  it('keeps the middle vertex of a longer line', () => {
    const line: Coordinate[] = [
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ]
    expect(streamReadPoint(line)).toEqual([2, 2])
    expect(streamReadPoint([[0, 0]])).toEqual([0, 0])
    expect(streamReadPoint([])).toBeUndefined()
  })
})
