import { describe, expect, it } from 'vitest'
import {
  durationMs,
  expandTimeDimension,
  legendUrl,
  MAX_TIMES,
  parseTimeDimension,
  tileBbox3857,
  tileTemplate,
  timeAtOrBefore,
} from './geomet'

// Trimmed from GeoMet's answer of 14 December 2026.
const CAPABILITIES = `<Layer queryable="1"><Name>RADAR_1KM_RRAI</Name><Title>Radar precipitation rate for rain [mm/h]</Title>
<Dimension name="time" units="ISO8601" default="2026-12-14T18:00:00Z" nearestValue="0">2026-12-14T17:30:00Z/2026-12-14T18:00:00Z/PT6M</Dimension>
<Style><Name>Radar-Rain_14colors</Name></Style></Layer>
<Layer><Name>NO_TIME</Name></Layer>`

describe('time dimensions', () => {
  it('reads durations of days, hours, minutes and seconds', () => {
    expect(durationMs('PT6M')).toBe(360_000)
    expect(durationMs('P1DT1H')).toBe(90_000_000)
    expect(durationMs('PT')).toBeNull()
    expect(durationMs('P1Y')).toBeNull()
  })

  it('expands ranges and lists, sorted and without repeats', () => {
    expect(expandTimeDimension('2026-12-14T17:48:00Z/2026-12-14T18:00:00Z/PT6M,2026-12-14T17:00:00Z')).toEqual([
      '2026-12-14T17:00:00Z',
      '2026-12-14T17:48:00Z',
      '2026-12-14T17:54:00Z',
      '2026-12-14T18:00:00Z',
    ])
  })

  it('cuts a long range to its latest times, on the step', () => {
    const times = expandTimeDimension('2026-12-01T00:00:00Z/2026-12-14T17:40:00Z/PT10M')
    expect(times).toHaveLength(MAX_TIMES)
    expect(times.at(-1)).toBe('2026-12-14T17:40:00Z')
    expect(times.every((time) => time.endsWith('0:00Z'))).toBe(true)
  })

  it('reads one layer’s dimension and default from a capabilities document', () => {
    const dimension = parseTimeDimension(CAPABILITIES, 'RADAR_1KM_RRAI')
    expect(dimension?.times).toHaveLength(6)
    expect(dimension?.latest).toBe('2026-12-14T18:00:00Z')
    expect(parseTimeDimension(CAPABILITIES, 'NO_TIME')).toBeNull()
    expect(parseTimeDimension(CAPABILITIES, 'MISSING')).toBeNull()
  })

  it('asks a slower layer for its own latest time at or before the shown one', () => {
    const lightning = ['2026-12-14T17:30:00Z', '2026-12-14T17:40:00Z', '2026-12-14T17:50:00Z']
    expect(timeAtOrBefore(lightning, '2026-12-14T17:48:00Z')).toBe('2026-12-14T17:40:00Z')
    expect(timeAtOrBefore(lightning, '2026-12-14T17:00:00Z')).toBe('2026-12-14T17:30:00Z')
    expect(timeAtOrBefore([], '2026-12-14T17:00:00Z')).toBeNull()
  })
})

describe('tiles', () => {
  it('builds a GetMap template with a style or an SLD and a time', () => {
    const url = tileTemplate('RADAR_1KM_RRAI', { style: 'Radar-Rain_14colors', time: '2026-12-14T18:00:00Z' })
    expect(url).toContain('LAYERS=RADAR_1KM_RRAI&STYLES=Radar-Rain_14colors&CRS=EPSG:3857&BBOX={bbox-epsg-3857}')
    expect(url).toContain('WIDTH=512&HEIGHT=512')
    expect(url).toMatch(/TIME=2026-12-14T18%3A00%3A00Z$/)
    expect(tileTemplate('X', { sld: '<a b="c"/>' })).toContain('SLD_BODY=%3Ca%20b%3D%22c%22%2F%3E')
    expect(legendUrl('L', '')).not.toContain('STYLE=')
  })

  it('gives a tile’s Web Mercator bounds as MapLibre would', () => {
    expect(tileBbox3857(0, 0, 0)).toBe('-20037508.343,-20037508.343,20037508.343,20037508.343')
    expect(tileBbox3857(5, 5, 10)).toBe('-13775786.986,6261721.357,-12523442.714,7514065.629')
  })
})
