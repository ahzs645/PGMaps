import { afterAll, describe, expect, it, vi } from 'vitest'
import { distanceKm, isochroneLines } from '@pgmaps/geo-toolkit/calculations'
import { loadTestModel } from '../dev-flatten/testModel'
import { snapPoint } from '../dev-flatten/routing'
import { filterPlaces, SPEED, starts, walkingNetwork, walkingPlaces, walkOrigin } from './walk'

afterAll(() => vi.unstubAllGlobals())

describe('Walking distance', () => {
  for (const city of ['sf', 'pg'] as const) {
    it('uses the ' + city + ' walk graph for streets, routes and search', async () => {
      const model = await loadTestModel(city)
      const origin = snapPoint(model, starts[city], 'walk')
      expect(walkOrigin(model, 0, 0)).toBeNull()
      const walk = walkingNetwork(model, origin, walkingPlaces(model))
      const close = filterPlaces(walk.results, 15, '')
      expect(close.length).toBeGreaterThan(10)
      const place = close[close.length - 1]
      const route = walk.routeTo(place.node)
      expect(distanceKm(route[0], [origin.lon, origin.lat])).toBeLessThan(0.003)
      const length = route.slice(1).reduce((sum, p, i) => sum + distanceKm(route[i], p), 0)
      expect(Math.abs(((length + place.accessKm) * 60) / SPEED - place.minutes)).toBeLessThan(1.2)
      const streets = isochroneLines(walk.edges, 15).coordinates
      expect(streets.length).toBeGreaterThan(isochroneLines(walk.edges, 5).coordinates.length)
      expect(filterPlaces(walk.results, place.minutes - 1, place.name)).not.toContain(place)
      expect(filterPlaces(walk.results, place.minutes, place.name.toUpperCase())).toContain(place)
      if (city === 'sf') {
        const bridge = filterPlaces(walk.results, null, 'Golden Gate Bridge').find(
          (p) => p.name === 'Golden Gate Bridge',
        )!
        expect(bridge.minutes).toBeGreaterThan(30)
        expect(filterPlaces(walk.results, 60, 'golden gate')).toContain(bridge)
        expect(close).not.toContain(bridge)
        const crossings = isochroneLines(walk.edges, 60).coordinates
        expect(crossings.some((line) => line.some(([lon, lat]) => lon < -122.47 && lat > 37.825))).toBe(true)
        expect(streets.some((line) => line.some(([, lat]) => lat > 37.817))).toBe(false)
      }
    })
  }
})
