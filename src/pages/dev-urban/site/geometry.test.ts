import { describe, expect, it } from 'vitest'
import { circleMeasurementStats, distanceKm } from '@pgmaps/geo-toolkit/calculations'
import { sketchFeatures, sketchStats } from '@/lib/geo/mapSketch'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { readSite } from '../validation'
import type { LngLat } from '../types'
import { drawnSite, importedSite } from './geometry'

const center: LngLat = [-122.77, 53.916]
const edge: LngLat = [-122.769, 53.917]

describe('urban site boundaries', () => {
  it('accepts an exact 25 m² as drawn in local metres and rejects smaller areas', () => {
    const square = siteRectangle([-122.77, 53.916], 5, 5)
    expect(readSite(square)).toEqual(square)
    expect(() => readSite(siteRectangle([-122.77, 53.916], 4.999, 5))).toThrow(/25 m²/)
  })

  it('draws the same rectangle in either direction and rejects flat boxes', () => {
    const rectangle = drawnSite('rectangle', [center, edge])
    expect(rectangle.coordinates[0]).toEqual([center, [edge[0], center[1]], edge, [center[0], edge[1]], center])
    expect(drawnSite('rectangle', [edge, center])).toEqual(rectangle)
    expect(() => drawnSite('rectangle', [center, [edge[0], center[1]]])).toThrow(/different point/)
  })

  it('uses the same ring and kilometre units as the existing measurement overlay', () => {
    const circle = drawnSite('circle', [center, edge])
    expect(circle).toEqual(sketchFeatures('circle', 'complete', [center, edge], null).circle.features[0].geometry)
    expect(circleMeasurementStats(center, edge)?.radius).toBeCloseTo(distanceKm(center, edge), 10)
    expect(sketchFeatures('circle', 'complete', [center, center], null).circle.features).toEqual([])
    expect(() => drawnSite('circle', [center, center])).toThrow(/different point/)
  })

  it('closes without mutating the draft and retains the existing path measurement behaviour', () => {
    const points: LngLat[] = [center, [edge[0], center[1]], edge]
    expect(drawnSite('site', points).coordinates[0]).toEqual([...points, center])
    expect(points).toHaveLength(3)
    const line = sketchStats('polygon', points, false)!
    const closed = sketchStats('polygon', points, true)!
    expect(line.area).toBeGreaterThan(3000)
    expect(closed.area).toBe(line.area)
    expect(closed.length - line.length).toBeCloseTo(distanceKm(edge, center))
  })

  it('imports one polygon with holes and refuses to discard extra parts or features', () => {
    const outer = drawnSite('rectangle', [center, edge]).coordinates[0]
    const hole = drawnSite('rectangle', [
      [-122.7698, 53.9162],
      [-122.7696, 53.9164],
    ]).coordinates[0]
    const polygon: GeoJSON.Polygon = { type: 'Polygon', coordinates: [outer, hole] }
    const collection = (...geometries: GeoJSON.Geometry[]): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: geometries.map((geometry) => ({ type: 'Feature', geometry, properties: {} })),
    })
    expect(importedSite(collection(polygon))).toEqual(polygon)
    expect(importedSite(collection({ type: 'MultiPolygon', coordinates: [polygon.coordinates] }))).toEqual(polygon)
    expect(() => importedSite(collection(polygon, polygon))).toThrow(/single polygon/)
    const exported = collection({ type: 'Polygon', coordinates: [hole] }, polygon)
    exported.features[0].properties = { studioLayer: 'building' }
    exported.features[1].properties = { studioLayer: 'study' }
    expect(importedSite(exported)).toEqual(polygon)
    exported.features[0].properties = { studioLayer: 'study' }
    expect(() => importedSite(exported)).toThrow(/single polygon/)
    expect(() => importedSite(collection({ type: 'MultiPolygon', coordinates: [[outer], [hole]] }))).toThrow(
      /single polygon/,
    )
    expect(() => importedSite(collection({ type: 'Point', coordinates: center }))).toThrow(/single polygon/)
  })
})
