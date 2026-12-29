import { describe, expect, it } from 'vitest'
import './geographyTesting'
import {
  compassHatch,
  compassInsetPoint,
  compassPlace,
  compassView,
  liveHatchAreas,
  liveIllustrations,
} from './liveGeography'
import { legendLandmarks, legendShows, toggleLegend, type LegendLayerId } from './liveLegend'

const all = {
  layers: { hatching: true, roads: true, symbols: true },
  detail: { highways: true, connections: true, rivers: true, trees: true, mountains: true, names: true },
}

describe('the live legend’s switches', () => {
  it('turn one thing off and back, and leave the rest alone', () => {
    for (const id of ['hatching', 'highways', 'connections', 'rivers', 'trees', 'mountains'] as LegendLayerId[]) {
      const off = toggleLegend(all, id)
      expect(legendShows(id, off)).toBe(false)
      expect(off.layers.roads).toBe(true)
      expect(toggleLegend(off, id)).toEqual(all)
    }
  })
  it('share the roads’ switch: the last one off turns it off, and either comes back alone', () => {
    const none = toggleLegend(toggleLegend(all, 'highways'), 'connections')
    expect(none).toEqual({ ...all, layers: { ...all.layers, roads: false } })
    const one = toggleLegend(none, 'connections')
    expect([legendShows('highways', one), legendShows('connections', one)]).toEqual([false, true])
  })
})

describe('the live legend’s landmarks', () => {
  const landmarks = legendLandmarks(liveIllustrations())
  it('name each sign once, with every place it stands', () => {
    const labels = landmarks.map(({ label }) => label)
    expect(new Set(labels).size).toBe(labels.length)
    expect(landmarks.find(({ label }) => label === 'Destinations')?.pieces).toHaveLength(3)
    expect(landmarks.find(({ label }) => label === 'Highway 1')?.pieces).toHaveLength(2)
    expect(labels.slice(-4)).toEqual(['Highway 1', 'Highway 3', 'Highway 5', 'Highway 99'])
    expect(labels.some((label) => /wave|tree|Kelowna/i.test(label))).toBe(false)
  })
})

describe('the compass', () => {
  it('puts a place on its inset and takes it back to the ground', () => {
    const kamloops = [-120.34, 50.68] as [number, number]
    const [lng, lat] = compassPlace(compassInsetPoint(kamloops))
    expect(lng).toBeCloseTo(kamloops[0], 5)
    expect(lat).toBeCloseTo(kamloops[1], 5)
    // North is up and east is right.
    const north = compassInsetPoint([-122.7, 58.8])
    expect(north[1]).toBeLessThan(compassInsetPoint(kamloops)[1])
    expect(compassInsetPoint([-115, 49.5])[0]).toBeGreaterThan(compassInsetPoint(kamloops)[0])
  })
  it('is green where the map is hatched: the coast and its islands, not the interior', () => {
    const green = compassHatch(liveHatchAreas('coastal'))
    const holds = (lngLat: [number, number]) => {
      const [x, y] = compassInsetPoint(lngLat)
      return green.some((d) => {
        let inside = false
        for (const ring of d.split('Z').filter(Boolean)) {
          const points = ring
            .slice(1)
            .split('L')
            .map((pair) => pair.split(',').map(Number))
          points.forEach(([ax, ay], i) => {
            const [bx, by] = points[(i + 1) % points.length]
            if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside
          })
        }
        return inside
      })
    }
    for (const wet of [
      [-125.7, 49.8], // Vancouver Island
      [-127.5, 52.5], // the Great Bear coast
      [-132.2, 53.5], // Haida Gwaii
    ] as [number, number][])
      expect(holds(wet)).toBe(true)
    for (const dry of [
      [-120.3, 50.7], // Kamloops
      [-122.7, 53.9], // Prince George
      [-120.8, 56.2], // Fort St. John
    ] as [number, number][])
      expect(holds(dry)).toBe(false)
    expect(compassHatch(liveHatchAreas('province'))).toHaveLength(1)
  })
  it('shows the view as an outline, and a view too small to see as a dot', () => {
    expect(compassView([-125, 49, -118, 52]).dot).toBeNull()
    const { dot, d } = compassView([-123.2, 49.2, -123, 49.3])
    expect(d).toMatch(/^M.*Z$/)
    expect(dot).not.toBeNull()
    // A view past the southern border stays one closed box, and none leaves the compass's square.
    const places = (path: string) =>
      path
        .slice(1, -1)
        .split('L')
        .map((pair) => pair.split(',').map(Number))
    for (const view of [
      [-121, 48.2, -114, 51.5],
      [-141, 47, -112, 61],
      [-400, -85, 300, 85],
    ] as [number, number, number, number][]) {
      const outline = compassView(view).d
      expect(outline).toMatch(/^M[^MZ]*Z$/)
      for (const [x, y] of places(outline)) {
        expect(Math.abs(x - 116)).toBeLessThanOrEqual(112)
        expect(Math.abs(y - 114.5)).toBeLessThanOrEqual(110.5)
      }
    }
    expect(compassView([-125, 49, -118, 52]).d.split('L')).toHaveLength(32)
    expect(compassView([-90, 41, -86, 44]).d).toBe('')
    // The whole world is a view too.
    expect(compassView([-400, -85, 300, 85]).d).not.toMatch(/NaN|Infinity/)
  })
})
