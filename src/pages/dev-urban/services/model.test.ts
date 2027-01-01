import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { boundsCenter, distanceKm } from '@pgmaps/geo-toolkit/calculations'
import { GTFS_SUMMARY_PATH } from '@/maps/scorebuilder/hooks/useTransitData'
import { CIVIC_BOUNDS, ROOF_BOUNDS } from '../data'
import { boundsPolygon } from '../study'
import type { ContextData, LngLat } from '../types'
import { callCounts, destinations, educationRecipe, nearbyServices, retailRecipe, type Inputs } from './model'

async function asset(path: string) {
  return JSON.parse(await readFile(new URL(`../../../../public${path}`, import.meta.url), 'utf8'))
}

describe('Prince George services within a straight-line radius', () => {
  let inputs: Inputs
  const campus = boundsCenter(boundsPolygon(ROOF_BOUNDS))!
  const civic = boundsCenter(boundsPolygon(CIVIC_BOUNDS))!

  beforeAll(async () => {
    const stops: ContextData['stops'] = await asset('/data/citypg/transit_bus_stops.geojson')
    stops.features = stops.features.filter(({ properties }) => properties?.LifeCycleStatus !== 'RMV')
    inputs = {
      retail: destinations(await asset(retailRecipe!.sourcePath!), retailRecipe),
      education: destinations(await asset(educationRecipe!.sourcePath!), educationRecipe),
      stops,
      gtfs: callCounts(await asset(GTFS_SUMMARY_PATH)),
    }
  })

  it('uses both Score Builder categories at the campus bounds centre', () => {
    expect(inputs.retail).toHaveLength(328)
    expect(inputs.education).toHaveLength(205)
    expect(inputs.gtfs?.size).toBe(562)
    const { metadata, points, groups, ring } = nearbyServices(campus, 1000, inputs)!
    expect(metadata).toMatchObject({
      retail: 1,
      education: 3,
      child_care: 2,
      school_k12: 0,
      post_secondary: 1,
      stops: 1,
      matched_stops: 1,
      busiest_stop_calls: 118,
      city_stops: 442,
      city_matched_stops: 438,
    })
    expect(groups.stops[0].properties).toMatchObject({
      name: 'UNBC Exchange Bay A',
      distance_m: 191,
      weekday_calls: 118,
    })
    expect(points.features).toHaveLength(6)
    expect(points.features.every(({ properties }) => !('id' in properties) && !('address' in properties))).toBe(true)
    expect(ring[0]).toEqual(ring.at(-1))
    for (const point of ring) expect(distanceKm(campus, point)).toBeCloseTo(1, 4)
  })

  it('distinguishes recorded stop calls from total trips and missing summary data', () => {
    const { metadata, groups } = nearbyServices(civic, 1000, inputs)!
    expect(metadata).toMatchObject({
      retail: 119,
      education: 16,
      child_care: 11,
      school_k12: 4,
      post_secondary: 1,
      stops: 57,
      matched_stops: 57,
      busiest_stop_calls: 175,
    })
    expect(groups.retail[0].properties.distance_m).toBe(136)
    expect(nearbyServices(civic, 400, inputs)?.metadata).toMatchObject({ retail: 35, education: 7, stops: 13 })
    expect(nearbyServices(civic, 2000, inputs)?.metadata).toMatchObject({ retail: 141, education: 37, stops: 111 })
    const unavailable = nearbyServices(civic, 1000, { ...inputs, retail: null, gtfs: null })!
    expect(unavailable.metadata).toMatchObject({
      retail: null,
      education: 16,
      stops: 57,
      matched_stops: null,
      busiest_stop_calls: null,
    })
    expect(unavailable.groups.stops.every((s) => s.properties.weekday_calls === null)).toBe(true)
  })

  it('uses StopID rather than a matching object id, and keeps an explicit zero', () => {
    const stops: ContextData['stops'] = {
      type: 'FeatureCollection',
      features: [1, 2, 3].map((StopID) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: campus },
        properties: { StopID, OBJECTID: 12 },
      })),
    }
    const gtfs = callCounts([
      { stopId: '1', weekdayTrips: 0 },
      { stop_id: '12', weekday_trips: 5 },
      { stopId: '2', weekdayTrips: null },
    ])
    const { metadata, groups } = nearbyServices(campus, 400, { ...inputs, stops, gtfs })!
    expect(metadata).toMatchObject({ stops: 3, matched_stops: 1, busiest_stop_calls: 0 })
    expect(groups.stops.map((stop) => stop.properties.weekday_calls)).toEqual([0, null, null])
  })

  it('counts only selected categories and measures the unrounded distance to the radius', () => {
    const origin: LngLat = [0, 0]
    const rows = destinations(
      {
        type: 'FeatureCollection',
        features: [399.9, 400.1, 50, 399.6].map((distance, index) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [((distance / 6371000) * 180) / Math.PI, 0] },
          properties: { id: index, retailService: index !== 2 },
        })),
      },
      retailRecipe,
    )
    expect(rows).toHaveLength(3)
    const result = nearbyServices(origin, 400, { retail: rows, stops: null, gtfs: null, education: null })!
    expect(result.metadata).toMatchObject({ retail: 2, stops: null, education: null, city_stops: null })
    expect(result.groups.retail[0].properties).toMatchObject({ record: '3', distance_m: 400 })
  })

  it('suppresses out-of-region comparisons and rejects malformed sources', () => {
    expect(nearbyServices([0, 0], 1000, inputs)).toBeNull()
    expect(nearbyServices([NaN, 54], 1000, inputs)).toBeNull()
    expect(() => nearbyServices(civic, 2001, inputs)).toThrow(/radius/)
    expect(() => destinations({ type: 'FeatureCollection', features: [] }, educationRecipe)).toThrow(/destinations/)
    expect(() => callCounts([{ stopId: '123' }])).toThrow(/schedule/)
  })
})
