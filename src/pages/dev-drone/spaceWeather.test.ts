import { describe, expect, it } from 'vitest'
import { kpAt, parseKp, parseOrbits, satelliteCounts } from './spaceWeatherData'

const start = Date.UTC(2024, 0, 1) / 1000

describe('NOAA planetary Kp', () => {
  it('uses the matching 3-hour UTC window and preserves observation provenance', () => {
    const data = parseKp([
      { time_tag: '2024-01-01T00:00:00', kp: 0, observed: 'observed' },
      { time_tag: '2024-01-01T03:00:00Z', kp: 1.67, observed: 'estimated' },
      { time_tag: '2024-01-01T09:00:00', kp: 4.33, observed: 'predicted' },
    ])
    expect(kpAt(data, start - 1)).toBeNull()
    expect(kpAt(data, start + 10799)).toEqual({ start, value: 0, status: 'observed' })
    expect(kpAt(data, start + 10800)?.status).toBe('estimated')
    expect(kpAt(data, start + 6 * 3600)).toBeNull()
    expect(kpAt(data, start + 10 * 3600)?.value).toBe(4.33)
    expect(kpAt(data, start + 12 * 3600)).toBeNull()
  })

  it('also accepts SWPC tables without turning blanks, nulls, or invalid Kp into data', () => {
    const data = parseKp([
      ['time_tag', 'kp', 'observed', 'noaa_scale'],
      ['2024-01-01 00:00:00', '2.67', 'predicted', null],
      ['2024-01-01 03:00:00', ' ', 'predicted', null],
      ['2024-01-01 06:00:00', null, 'estimated', null],
      ['2024-01-01 09:00:00', 10, 'observed', null],
    ])
    expect(data.size).toBe(1)
    expect(kpAt(data, start)?.value).toBe(2.67)
    expect(() => parseKp([])).toThrow()
  })
})

// Artificial near-geostationary element set over Greenwich at this epoch
// (Greenwich sidereal angle about 100°). No production orbital data embedded.
const fixture = {
  OBJECT_NAME: 'GPS TEST',
  NORAD_CAT_ID: 1,
  EPOCH: '2024-01-01T00:00:00',
  MEAN_MOTION: 1.0027379,
  ECCENTRICITY: 0.0001,
  INCLINATION: 0.01,
  RA_OF_ASC_NODE: 100,
  ARG_OF_PERICENTER: 0,
  MEAN_ANOMALY: 0,
  BSTAR: 0,
  MEAN_MOTION_DOT: 0,
  MEAN_MOTION_DDOT: 0,
}
describe('open sky estimates', () => {
  it('rejects incomplete orbital elements instead of interpreting null angles as zero', () => {
    expect(() => parseOrbits([{ ...fixture, MEAN_ANOMALY: null }])).toThrow()
    expect(() => parseOrbits([{ ...fixture, EPOCH: '' }])).toThrow()
  })
  it('honours the elevation mask and site, distinguishing unknown from zero visible', () => {
    const orbits = parseOrbits([fixture])
    expect(satelliteCounts(orbits, { lat: 0, lng: 0 }, start, 30).counts).toEqual({
      GPS: 1,
      BeiDou: null,
      Galileo: null,
      GLONASS: null,
    })
    expect(satelliteCounts(orbits, { lat: 0, lng: 180 }, start, 10).counts.GPS).toBe(0)
    expect(satelliteCounts(orbits, { lat: 0, lng: 60 }, start, 10).counts.GPS).toBe(1)
    expect(satelliteCounts(orbits, { lat: 0, lng: 60 }, start, 30).counts.GPS).toBe(0)
    expect(satelliteCounts(orbits, { lat: 0, lng: 0 }, start + 8 * 86400, 10)).toMatchObject({
      skipped: 1,
      counts: { GPS: null },
    })
  })

  it('selects the four GNSS systems, omits augmentation payloads and retains each NORAD id once', () => {
    const names = [
      'GPS BIII-1',
      'COSMOS 2433 (720)',
      'GSAT0101 (GALILEO-PFM)',
      'BEIDOU-3 M1',
      'GSAT-8 (GAGAN/PRN 127)',
      'QZS-3 (QZSS/PRN 199)',
    ]
    const rows = names.map((OBJECT_NAME, index) => ({ ...fixture, OBJECT_NAME, NORAD_CAT_ID: index + 1 }))
    const orbits = parseOrbits([...rows, { ...fixture, EPOCH: '2022-01-01T00:00:00' }])
    expect(orbits).toHaveLength(4)
    expect(satelliteCounts(orbits, { lat: 0, lng: 0 }, start, 10).counts).toEqual({
      GPS: 1,
      GLONASS: 1,
      Galileo: 1,
      BeiDou: 1,
    })
    expect(() => parseOrbits({ error: 'network' })).toThrow()
  })
})
