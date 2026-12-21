import { describe, expect, it } from 'vitest'
import {
  areaRatio,
  areaText,
  outlineVertices,
  parseGradient,
  parseIndexPoint,
  parseWatershed,
  percentText,
} from './fwaCrossing'

const point = (blue_line_key: number, downstream_route_measure: number, distance_to_stream: number) => ({
  properties: { blue_line_key, downstream_route_measure, distance_to_stream },
})

describe('reading the FWA API at a crossing', () => {
  it('places the point on the stream’s own blue line, else the nearest stream', () => {
    const body = { features: [point(1, 500, 30), point(2, 115.18, 0.82)] }
    expect(parseIndexPoint(body)).toEqual({ blueLineKey: 2, measureM: 115.18, distanceM: 0.82 })
    expect(parseIndexPoint(body, 1)).toEqual({ blueLineKey: 1, measureM: 500, distanceM: 30 })
    expect(parseIndexPoint(body, 3)).toBeNull()
    expect(() => parseIndexPoint({})).toThrow('no feature list')
  })

  it('reads the watershed’s area and outline, and none off the network', () => {
    const square = {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    }
    const w = parseWatershed({
      features: [{ properties: { area_ha: 120.17, refine_method: 'DEM' }, geometry: square }],
    })
    expect(w).toMatchObject({ areaHa: 120.17, refineMethod: 'DEM' })
    expect(outlineVertices(w!.outline)).toBe(4)
    expect(parseWatershed({ features: [] })).toBeNull()
    expect(() => parseWatershed({ features: [{ properties: { area_ha: 0 }, geometry: square }] })).toThrow()
    expect(() => parseWatershed({ features: [{ properties: { area_ha: 5 }, geometry: null }] })).toThrow()
  })

  it('summarises the slope rows in upstream order, however they come', () => {
    const row = (d: number, dz: number, uz: number) => ({
      downstream_measure: d,
      upstream_measure: d + 100,
      downstream_z: dz,
      upstream_z: uz,
      gradient: (uz - dz) / 100,
    })
    const g = parseGradient([row(200, 704, 712), row(0, 700, 702), row(100, 702, 704)])
    expect(g.firstInterval).toBeCloseTo(0.02)
    expect(g.steepest).toBeCloseTo(0.08)
    expect(g.readM).toBe(300)
    expect(g.overReach).toBeCloseTo(0.04)
    expect(parseGradient([])).toMatchObject({ firstInterval: null, overReach: null, readM: 0 })
    expect(() => parseGradient({ features: [] })).toThrow('no slope rows')
  })

  it('writes areas and gradients for the panel', () => {
    expect(areaText(4.25)).toBe('4.3 ha')
    expect(areaText(120.17)).toBe('120 ha')
    expect(areaText(4321)).toBe('43.2 km²')
    expect(areaText(123_456)).toBe('1235 km²')
    expect(percentText(0.0316)).toBe('3.2 %')
    expect(areaRatio(100, 150)).toBe(1.5)
    expect(areaRatio(150, 100)).toBe(1.5)
    expect(areaRatio(null, 100)).toBeNull()
  })
})
