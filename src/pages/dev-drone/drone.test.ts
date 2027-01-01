import { describe, expect, it } from 'vitest'
import { nearest, overlaps, parsePlaces, parseZones } from './aviation'
import { buckets, forecastUrl, parseForecast, parseRadar, reading } from './weather'

const site = { lat: 53.917, lng: -122.75 }

describe('drone weather', () => {
  it('requests the pin first and 24 nearby samples in one hourly request, including at the date line', () => {
    const params = new URL(forecastUrl({ ...site, lng: 179.99 })).searchParams
    const lats = params.get('latitude')!.split(',').map(Number)
    const lngs = params.get('longitude')!.split(',').map(Number)
    expect([lats[0], lngs[0]]).toEqual([site.lat, 179.99])
    expect(new Set(lngs.map((lng, i) => [lng, lats[i]].join(','))).size).toBe(25)
    expect(lngs.every((lng) => Math.abs(lng) <= 180)).toBe(true)
    expect(params.get('wind_speed_unit')).toBe('ms')
    expect(params.get('forecast_days')).toBe('5')
    expect(params.get('timeformat')).toBe('unixtime')
  })

  it('keeps zero, null and missing values distinct from a positive reading and drops time-misaligned neighbours', () => {
    const pin = {
      latitude: 53.9,
      longitude: -122.7,
      hourly: { time: [0, 3600], precipitation: [0, null], temperature_2m: [-4, 1] },
    }
    const samples = parseForecast([pin, { ...pin, hourly: { time: [3600, 7200] } }])
    expect(samples).toEqual([pin])
    expect(reading(samples[0], 'precipitation', 0)).toBe(0)
    expect(reading(samples[0], 'precipitation', 1)).toBeNull()
    expect(reading(samples[0], 'pressure_msl', 0)).toBeNull()
    expect(reading(samples[0], 'temperature_2m', 0)).toBe(-4)
    expect(() => parseForecast([null, pin])).toThrow()
  })

  it('uses only observed radar paths and Pacific timestamps in time order', () => {
    const past = [
      { time: 3600, path: '/v2/radar/b' },
      { time: 0, path: '/v2/radar/a' },
    ]
    expect(
      parseRadar({
        radar: {
          past: [...past, { time: 1, path: 'https://unexpected.com' }],
          nowcast: [{ time: 7200, path: '/v2/radar/c' }],
        },
      }),
    ).toEqual([past[1], past[0]])
    expect(() => parseRadar({ radar: { past: [] } })).toThrow()
    expect(buckets([0, 3600]).map((b) => b.tickLabel)).toEqual(['16:00', '17:00'])
  })
})

const area = {
  type: 'Feature',
  properties: { name: 'Local test', category: 'Example' },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-123, 53],
        [-122, 53],
        [-122, 54],
        [-123, 54],
        [-123, 53],
      ],
    ],
  },
}

describe('aviation context', () => {
  it('filters closed places and empty coordinates, preserves quoted names and computes true bearing', () => {
    const data = parsePlaces(`type,ident,name,latitude_deg,longitude_deg
heliport,HEL,Heliport,54.1,-122.75
closed,OLD,Closed,53.917,-122.75
small_airport,X,"Airport, test",53.92,-122.75
small_airport,BAD,Missing,,-122.75`)
    const results = nearest(data, site)
    expect(results.map((p) => p.id)).toEqual(['X', 'HEL'])
    expect(results[0]).toMatchObject({ name: 'Airport, test', kind: 'airport', degrees: 0 })
    expect(results[0].km).toBeCloseTo(0.334, 2)
  })

  it('tests polygons, holes and multipolygons without trusting a supplied bounding box', () => {
    const hole = [
      [-122.9, 53.8],
      [-122.9, 53.95],
      [-122.6, 53.95],
      [-122.6, 53.8],
      [-122.9, 53.8],
    ]
    const multi = {
      ...area,
      properties: { type: 'Notice' },
      geometry: { type: 'MultiPolygon', coordinates: [area.geometry.coordinates] },
    }
    const cutout = { ...area, geometry: { type: 'Polygon', coordinates: [...area.geometry.coordinates, hole] } }
    const zones = parseZones(
      JSON.stringify({ type: 'FeatureCollection', features: [{ ...area, bbox: [0, 0, 1, 1] }, multi, cutout] }),
    )
    expect(overlaps(zones, site).map((f) => f.properties.category)).toEqual(['Example', 'Notice'])
    expect(overlaps(zones, { lat: 55, lng: -123 })).toHaveLength(0)
  })

  it('accepts local point categories without counting them as zones', () => {
    const points = parseZones(
      JSON.stringify({
        ...area,
        properties: { category: 'Service centre' },
        geometry: { type: 'Point', coordinates: [site.lng, site.lat] },
      }),
    )
    expect(points.features[0].properties.category).toEqual('Service centre')
    expect(overlaps(points, site)).toHaveLength(0)
  })

  it('rejects an entire import if any zone is malformed', () => {
    const open = { ...area, geometry: { type: 'Polygon', coordinates: [area.geometry.coordinates[0].slice(1)] } }
    expect(() => parseZones(JSON.stringify({ type: 'FeatureCollection', features: [area, open] }))).toThrow()
    expect(() => parseZones(JSON.stringify({ ...area, geometry: { type: 'Point', coordinates: [1, 92] } }))).toThrow()
  })
})
