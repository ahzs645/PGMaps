import type { Cloud } from '../../cloud'
import { heightBands, preparePoints, surveyPair } from './dateData'
import { matchDateRasters } from './dateRasters'
import { matchDateTiles } from './dateTiles'
import { voxelProfiles } from './dateVoxels'

/** Cache a calculation, including a validation failure, for just this mounted survey pair. */
function onDemand<T>(calculate: () => T) {
  let result: { value: T; error?: never } | { value: null; error: string } | undefined
  return () => {
    if (!result) {
      try {
        result = { value: calculate() }
      } catch (error) {
        result = { value: null, error: error instanceof Error ? error.message : 'The survey product is invalid.' }
      }
    }
    return result
  }
}

export function dateProducts(cloud: Cloud, other: Cloud) {
  const pair = surveyPair(cloud, other)
  const points = onDemand(() => {
    const data = preparePoints(pair)
    return {
      data,
      bands: {
        1: onDemand(() => heightBands(data, 1)),
        2: onDemand(() => heightBands(data, 2)),
        5: onDemand(() => heightBands(data, 5)),
      },
    }
  })
  return {
    pair,
    points,
    // Checking the 16 tile footprints is cheap and prevents offering mismatched surveys.
    tiles: onDemand(() => matchDateTiles(pair))(),
    rasters: cloud.rasters && other.rasters ? onDemand(() => matchDateRasters(pair)) : null,
    profiles: cloud.voxels && other.voxels ? onDemand(() => voxelProfiles(pair)) : null,
  }
}
