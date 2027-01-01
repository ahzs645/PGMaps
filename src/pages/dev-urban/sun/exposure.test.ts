import { describe, expect, it } from 'vitest'
import { pointInPolygon } from '@pgmaps/geo-toolkit/calculations'
import { offsetPoint, siteRectangle, solarDay } from '@pgmaps/geo-toolkit/planning'
import type { LngLat } from '../types'
import { groundExposure, STEP_MINUTES } from './exposure'
import { MIN_ELEVATION, studyShade } from './shadows'

const centre: LngLat = [-122.813, 53.893]
const block = { geometry: siteRectangle(centre, 20, 18), heightM: 15, floors: null }
const unknown = { geometry: siteRectangle(offsetPoint(centre, 25, 8), 9, 15), heightM: null, floors: null }
const site = siteRectangle(centre, 100, 100)
site.coordinates.push(siteRectangle(offsetPoint(centre, -25, 8), 8, 12).coordinates[0])
const day = solarDay('2026-06-21', 'America/Vancouver', { lng: centre[0], lat: centre[1] })!
const scene = {
  site,
  buildings: [block, { ...block, heightM: null, floors: 5 }, unknown],
  floorHeightM: 3,
  samples: day.samples,
}

describe('open ground sun exposure', () => {
  it('matches independent polygon overlays across the day, excludes occupied ground and counts overlapping casts once', () => {
    const result = groundExposure(scene)
    expect(result).toMatchObject({ supplied: 1, estimated: 1, missing: 1 })
    const samples = day.samples.filter((sun, i) => i % 2 === 1 && sun.altitude >= MIN_ELEVATION)
    expect(result.times).toHaveLength(samples.length)
    expect(samples.length).toBeGreaterThan(80)
    const overlays = samples.map((sun) => studyShade({ ...scene, sun }).geometry)
    const counts = Array(overlays.length).fill(0)
    for (const { geometry, properties } of result.data.features) {
      const [lng, lat] = geometry.coordinates
      expect(pointInPolygon(site, lng, lat)).toBe(true)
      expect(pointInPolygon(block.geometry, lng, lat)).toBe(false)
      expect(pointInPolygon(unknown.geometry, lng, lat)).toBe(false)
      const lit = overlays.filter((polygon, i) => {
        if (pointInPolygon(polygon, lng, lat)) return false
        counts[i]++
        return true
      })
      expect(properties.sun_minutes).toBe(lit.length * STEP_MINUTES)
    }
    expect(result.times.map((t) => t.sunlit)).toEqual(counts)
    expect(Math.max(...counts)).toBeGreaterThan(Math.min(...counts))
  })

  it('rejects days with no usable sun, empty ground and missing heights', () => {
    expect(() => groundExposure({ ...scene, samples: day.samples.slice(0, 20) })).toThrow(/elevation/)
    expect(() => groundExposure({ ...scene, site: block.geometry })).toThrow(/open ground/)
    expect(() => groundExposure({ ...scene, buildings: [unknown] })).toThrow(/heights/)
  })
})
