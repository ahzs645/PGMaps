import { afterEach, describe, expect, it, vi } from 'vitest'
import { distances, parseShaking, readLines, shaking } from './earthquakeContext'
import { isEarthquake, readEarthquakes } from './earthquakes'
import { nearestBoundary } from './plateBoundary'
import { HOUR } from './records'

const at = Date.UTC(2026, 11, 29, 19)
const eventId = 'us7000u8wj'
const intensityURL = 'https://earthquake.usgs.gov/pdl/products/example/contents/download/cont_mi.json'
function product(url: string, status = 'UPDATE') {
  return {
    id: eventId,
    properties: {
      products: {
        shakemap: [
          {
            status,
            updateTime: at,
            properties: { maxmmi: 'nan', 'maxmmi-grid': '6.891', 'review-status': 'automatic' },
            contents: { 'download/cont_mi.json': { url } },
          },
        ],
      },
    },
  }
}
const line = {
  type: 'MultiLineString',
  coordinates: [
    [
      [147.83, -2.93],
      [147.86, -2.91],
    ],
  ],
}
const contour = { geometry: line, properties: { value: 3.5, units: 'mmi', color: '#90f2ff' } }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Selected USGS event', () => {
  it('measures the epicentre to the closest modelled arc, including its endpoints', () => {
    const lines = readLines(
      {
        features: [
          {
            geometry: {
              type: 'LineString',
              coordinates: [
                [179, 0],
                [-179, 0],
              ],
            },
            properties: { Name: 'PA-NA' },
          },
        ],
      },
      'plates',
    )
    expect(nearestBoundary([180, 1], lines)?.km).toBeCloseTo(111.195, 2)
    expect(nearestBoundary([178, 0], lines)?.km).toBeCloseTo(111.195, 2)
    expect(nearestBoundary([-179.5, 0], lines)?.names).toBe('Pacific and North America')
    expect(nearestBoundary([-179.5, 0], lines)?.km).toBeCloseTo(0)
  })
  it('sorts nearby events by great-circle distance even across the date line', () => {
    const feed = readEarthquakes(
      {
        features: [179.5, -179.5, 162].map((lon, i) => ({
          id: i === 0 ? eventId : 'other' + i,
          geometry: { type: 'Point', coordinates: [lon, 0, 5 + i] },
          properties: { mag: 4 + i, time: at - HOUR, mmi: 0, types: ',shakemap,' },
        })),
      },
      at,
    )
    const events = feed.records.filter(isEarthquake)
    expect(events[0].hasShakeMap).toBe(true)
    expect(events[0].rows).toContainEqual(['ShakeMap peak', undefined])
    const nearest = distances(events, events[0])
    expect(nearest.map((p) => p.event.eventId)).toEqual(['other1', 'other2'])
    expect(nearest[0].distance).toBeCloseTo(111.195, 2)
  })
  it('checks event identity, intensity units, remote host and deleted products', () => {
    expect(() => parseShaking(product(intensityURL), 'other')).toThrow()
    expect(parseShaking(product('https://example.org/cont_mi.json'), eventId).url).toBeUndefined()
    expect(parseShaking(product(intensityURL, 'DELETE'), eventId).url).toBeUndefined()
    const result = readLines({ features: [contour, { geometry: line, properties: { value: 1.4, units: 'g' } }] }, 'mmi')
    expect(result.features).toHaveLength(1)
    expect(result.features[0].properties).toEqual({ label: '3.5 MMI', color: '#90f2ff' })
  })
  it('loads the agency contours without deriving shaking from the magnitude', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(product(intensityURL)))
      .mockResolvedValueOnce(Response.json({ features: [contour] }))
    vi.stubGlobal('fetch', fetch)
    const result = await shaking(eventId, new AbortController().signal)
    expect(fetch.mock.calls[1][0]).toBe(intensityURL)
    expect(result).toMatchObject({ peak: 6.891, asOf: at, review: 'automatic' })
    expect(result.contours?.features[0].geometry).toEqual(line)
  })
  it('allows distinct PB2002 boundary encodings and ignores unrelated map records', () => {
    const names = ['EU-AF', 'EU/AF', 'EU\\AF', 'invalid']
    const data = { features: names.map((Name) => ({ geometry: line, properties: { Name } })) }
    expect(readLines(data, 'plates').features.map((f) => f.properties.label)).toEqual(['EU-AF', 'EU-AF', 'EU-AF'])
  })
})
