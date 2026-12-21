import { describe, expect, it } from 'vitest'

import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import {
  corridorExposureToGeoJson,
  createEmptyScene,
  parseScene,
  plannedBlockTarget,
  targetAreaHectares,
} from './scene'
import type { AnalysisResult, StationResult, TargetVisibility } from './types'

describe('a scheduled block in visual quality', () => {
  const geometry: GeoJSON.MultiPolygon = {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [-122, 54],
          [-122.1, 54],
          [-122, 54.1],
          [-122, 54],
        ],
      ],
      [
        [
          [-123, 54],
          [-123.1, 54],
          [-123, 54.1],
          [-123, 54],
        ],
      ],
    ],
  }
  const block = { name: 'Block 3', year: 2042, schedule: 'Deferred', shape: 'West edge', geometry }

  it('keeps all parts and the planned year through a scene reload without dating a past opening', () => {
    const target = plannedBlockTarget(block, [])
    const stored = parseScene({ ...createEmptyScene(), targets: [target] })
    expect(targetAreaHectares(target)).toEqual(blockAreaHa(geometry))
    expect(stored?.targets[0]).toMatchObject({
      role: 'block',
      name: block.name,
      source: 'Block planning · Deferred · West edge',
      geometry,
      plannedHarvestYear: 2042,
      harvestYear: null,
    })
  })

  it('guards against duplicate proposals, alternate shapes in the same site and years the scene cannot keep', () => {
    const target = plannedBlockTarget(block, [])
    expect(() => plannedBlockTarget({ ...block, name: 'Renamed' }, [target])).toThrow('already includes')
    const alternate = { ...geometry, coordinates: geometry.coordinates.slice(1) }
    expect(() => plannedBlockTarget({ ...block, geometry: alternate }, [target])).toThrow('already includes')
    expect(() => plannedBlockTarget({ ...block, year: 2210 }, [])).toThrow('2200')
  })
})

function station(index: number, visiblePercent: number): StationResult {
  return {
    lng: 0.01 * index,
    lat: 0,
    groundElevationMeters: 0,
    distanceAlongMeters: index * 150,
    visiblePercent,
  }
}

/** Only the fields `corridorExposureToGeoJson` reads. */
function target(targetId: string, role: TargetVisibility['role'], percents: number[]): TargetVisibility {
  return {
    targetId,
    role,
    stations: percents.map((percent, index) => station(index, percent)),
  } as unknown as TargetVisibility
}

function analysis(targets: TargetVisibility[], stationCount: number): AnalysisResult {
  return {
    stations: Array.from({ length: stationCount }, (_, index) => ({
      lng: 0.01 * index,
      lat: 0,
      groundElevationMeters: 0,
      distanceAlongMeters: index * 150,
    })),
    targets,
    assessmentStationIndex: 0,
  } as unknown as AnalysisResult
}

describe('corridorExposureToGeoJson', () => {
  const blockA = target('a', 'block', [0, 40, 80, 20])
  const blockB = target('b', 'block', [10, 0, 0, 0])
  const landform = target('land', 'landscape', [100, 100, 100, 100])

  it('draws the road between stations, not the stations', () => {
    const collection = corridorExposureToGeoJson(analysis([blockA], 4), 'a')

    expect(collection.features).toHaveLength(3)
    expect(collection.features.every((feature) => feature.geometry.type === 'LineString')).toBe(true)
  })

  it('gives each stretch the mean of the two stations it joins', () => {
    const percents = corridorExposureToGeoJson(analysis([blockA], 4), 'a').features.map((feature) =>
      Number(feature.properties?.visiblePercent),
    )
    expect(percents).toEqual([20, 60, 50])
  })

  it('takes the worst block when none is selected, so a hot road stays hot', () => {
    const percents = corridorExposureToGeoJson(analysis([blockA, blockB], 4), null).features.map((feature) =>
      Number(feature.properties?.visiblePercent),
    )
    // Worst block per station first, then the mean across the pair: station 0
    // sees 10% (of B), station 1 sees 40% (of A), so the stretch between is 25.
    // Grading on A alone would have shown 20 and lost the ground B is exposed on.
    expect(percents).toEqual([25, 60, 50])
  })

  it('ignores the landform — the road is graded by what it sees of the proposal', () => {
    const percents = corridorExposureToGeoJson(analysis([blockA, landform], 4), null).features.map((feature) =>
      Number(feature.properties?.visiblePercent),
    )
    expect(percents).toEqual([20, 60, 50])
  })

  it('falls back to every block when the selection was not assessed', () => {
    expect(corridorExposureToGeoJson(analysis([blockA], 4), 'missing').features).toHaveLength(3)
  })

  it('has nothing to draw without a run, a corridor, or a block', () => {
    expect(corridorExposureToGeoJson(null, 'a').features).toHaveLength(0)
    expect(corridorExposureToGeoJson(analysis([blockA], 1), 'a').features).toHaveLength(0)
    expect(corridorExposureToGeoJson(analysis([landform], 4), null).features).toHaveLength(0)
  })
})
