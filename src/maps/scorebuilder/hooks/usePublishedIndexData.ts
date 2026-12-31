import { useMemo } from 'react'
import { useFetchData } from '@/hooks/useFetchData'
import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import { PUBLISHED_INDEX_GEOGRAPHY, publishedIndexReleaseFor } from '../constants/publishedIndexMetrics'
import { parsePublishedIndexRelease, type PublishedIndexRows } from '../lib/publishedIndices'

const EMPTY_ROWS: PublishedIndexRows = new Map()

/**
 * The index published on this study area, by region code, while `enabled`. Only that release's file
 * is fetched. Both are synced from bcdatamapper; `optional` covers a checkout without them.
 */
export function usePublishedIndexData(enabled: boolean, boundarySource: BoundarySource, boundaryLevel: RegionLevel) {
  const release = enabled ? publishedIndexReleaseFor(boundarySource, boundaryLevel) : null
  const { data, loading, error } = useFetchData<unknown>(release ? PUBLISHED_INDEX_GEOGRAPHY[release].path : null, {
    enabled: release !== null,
    optional: true,
  })
  const rowsByCode = useMemo(
    () => (release && data ? parsePublishedIndexRelease(release, data) : EMPTY_ROWS),
    [data, release],
  )
  return { rowsByCode, loading: release !== null && loading, error: release !== null ? error : null }
}
