import { describe, expect, it } from 'vitest'
import { eyeClearing } from './analysis'
import { assessmentMaskSampler, maskAt } from './assessmentMasks'
import type { AssessmentMask } from './types'
import { lngLatToMercator } from '@/lib/forestry/terrain/terrain'

// The samplers a run asks at every step of a sightline through timber are fast paths: each must answer exactly as
// the plain test it stands in for.

const square = (w: number, s: number, e: number, n: number) => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
]

const masks: AssessmentMask[] = [
  {
    id: 'rock',
    name: 'Rock',
    kind: 'natural',
    source: '',
    geometry: { type: 'Polygon', coordinates: [square(-122.0, 53.0, -121.98, 53.02)] },
  },
  {
    id: 'patch',
    name: 'Patch',
    kind: 'retained',
    source: '',
    // A ring with a hole, beside a second part.
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [square(-121.99, 53.01, -121.96, 53.03), square(-121.985, 53.015, -121.975, 53.025)],
        [square(-121.95, 53.0, -121.94, 53.01)],
      ],
    },
  },
  {
    id: 'private',
    name: 'Private',
    kind: 'private',
    source: '',
    geometry: { type: 'Polygon', coordinates: [square(-121.97, 52.995, -121.945, 53.005)] },
  },
]

describe('assessmentMaskSampler', () => {
  it('answers as maskAt does, inside, outside, in holes and on overlaps', () => {
    const sample = assessmentMaskSampler(masks)
    for (let i = 0; i <= 80; i++)
      for (let j = 0; j <= 60; j++) {
        const lng = -122.005 + i * 0.0008,
          lat = 52.99 + j * 0.0008
        expect(sample(lng, lat)).toEqual(maskAt(masks, lng, lat))
      }
  })

  it('answers with no masks as maskAt([]) does, a fresh object each time', () => {
    const sample = assessmentMaskSampler([])
    const first = sample(-122, 53)
    expect(first).toEqual(maskAt([], -122, 53))
    expect(sample(-122, 53)).not.toBe(first)
  })
})

describe('eyeClearing', () => {
  it('is true exactly within the radius of a station', () => {
    const stations = [
      { lng: -122.0, lat: 53.0 },
      { lng: -121.99, lat: 53.004 },
      { lng: -121.97, lat: 53.0 },
    ]
    const radius = 50
    const near = eyeClearing(stations, radius)
    const r = radius / (40_075_016.686 * Math.cos((53 * Math.PI) / 180))
    const points = stations.map((s) => lngLatToMercator(s.lng, s.lat))
    const [x0, y0] = lngLatToMercator(-122.002, 52.998)
    const [x1, y1] = lngLatToMercator(-121.968, 53.006)
    let inside = 0
    for (let i = 0; i <= 200; i++)
      for (let j = 0; j <= 40; j++) {
        const x = x0 + ((x1 - x0) * i) / 200,
          y = y0 + ((y1 - y0) * j) / 40
        const expected = points.some(([sx, sy]) => Math.hypot(sx - x, sy - y) <= r)
        if (expected) inside++
        expect(near(x, y)).toBe(expected)
      }
    expect(inside).toBeGreaterThan(10)
  })
})
