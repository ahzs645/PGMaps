import { describe, expect, it } from 'vitest'
import type { HabitatSegment } from '@/lib/watershed/upstreamHabitat'
import { habitatFeatures } from './habitatLayers'

const piece = (over: Partial<HabitatSegment>): HabitatSegment => ({
  id: '1.0',
  linearFeatureId: 1,
  blueLineKey: 1,
  measureM: 0,
  upstreamMeasureM: 100,
  lengthM: 100.4,
  edgeType: 1000,
  inWaterbody: false,
  gradient: 0.0412,
  channelWidthM: 2.5,
  madM3s: null,
  streamOrder: 2,
  streamOrderParent: 3,
  barriersDownstream: ['196332'],
  access: { co: 1 },
  spawning: { co: 1 },
  rearing: { co: 0 },
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122, 54],
      [-122.001, 54.001],
    ],
  },
  ...over,
})

describe('the upstream network on the map', () => {
  it('colours each piece by the species chosen and drops pieces without geometry', () => {
    const fc = habitatFeatures([piece({}), piece({ id: '2', geometry: null })], 'co')
    expect(fc.features).toHaveLength(1)
    expect(fc.features[0].properties).toMatchObject({ habitat: 'spawning', lengthM: 100, gradientPercent: 4.1 })
    expect(habitatFeatures([piece({})], 'bt').features[0].properties!.habitat).toBe('none')
  })
})
