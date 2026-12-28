import { expect, it } from 'vitest'
import { balanceDensity, stopWeight, type Density } from './densityBalance'

const density = {
  intensityStops: [
    [9, 0.75],
    [15, 2.2],
  ],
  radiusStops: [
    [9, 14],
    [15, 42],
  ],
  opacity: 0.7,
  colorRamp: [
    [0, 'rgba(0,0,0,0)'],
    [1, '#ff0000'],
  ],
} as const satisfies Density
/** A town of points on a grid, with one corner ten times as busy. */
const town = (across: number): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: Array.from({ length: across * across }, (_, i) => {
    const [x, y] = [i % across, Math.floor(i / across)]
    const busy = x < across / 10 && y < across / 10
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.8 + (0.1 * x) / across, 53.9 + (0.05 * y) / across] },
      properties: { weight: busy ? 10 : 1 },
    }
  }),
})
const strength = (across: number, zoom: number, weightOf?: (weight: unknown) => number) =>
  balanceDensity(density, town(across), weightOf).intensityStops.find(([z]) => z === zoom)![1]

it('leaves a sparse map with its own strength', () => {
  expect(strength(3, 15)).toBeCloseTo(2.2)
  expect(balanceDensity(density, { type: 'FeatureCollection', features: [] })).toBe(density)
})
it('lowers the strength where thousands of points overlap, less as the map comes closer', () => {
  const [far, near] = [strength(80, 9), strength(80, 13)]
  expect(far).toBeLessThan(0.05)
  expect(near).toBeGreaterThan(far * 5)
  expect(near).toBeLessThan(1)
})
it('is about the same when points are sampled', () => {
  // 80 × 80 are all read, 160 × 160 one in four; four times the points need a quarter of the strength.
  expect(strength(80, 12) / strength(160, 12)).toBeGreaterThan(3)
  expect(strength(80, 12) / strength(160, 12)).toBeLessThan(5)
})
it('counts the weight a point carries, clamped as the map clamps it', () => {
  expect(strength(80, 12, () => 3)).toBeCloseTo(strength(80, 12) / 3)
  // One place in a hundred may pass the top colour; it does not dim the rest.
  expect(strength(80, 12, Number)).toBeCloseTo(strength(80, 12))
  expect([0, 1, 4.5, 8, 90].map((n) => stopWeight([1, 0.35, 8, 1], n))).toEqual([0.35, 0.35, 0.675, 1, 1])
})
