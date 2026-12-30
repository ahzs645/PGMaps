import { useMemo } from 'react'
import { useFetchAll } from '@/hooks/useFetchData'
import type { AreaMeasureRows } from '@/lib/areaMeasures/areaMeasures'
import { areaMeasureSetsFor } from '@/lib/areaMeasures/sets'
import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import { areaMeasureMetricRows } from '../lib/areaMeasureRows'

const EMPTY_ROWS: AreaMeasureRows = new Map()

/** Every PGMaps page's figures for this study area, by region code and metric key, while `enabled`. */
export function useAreaMeasures(enabled: boolean, boundarySource: BoundarySource, boundaryLevel: RegionLevel) {
  const files = useMemo(
    () =>
      enabled
        ? areaMeasureSetsFor(boundarySource, boundaryLevel).flatMap((set) => set.files.map((path) => ({ set, path })))
        : [],
    [enabled, boundarySource, boundaryLevel],
  )
  const urls = useMemo(() => files.map(({ path }) => path), [files])
  const { data, loading, error } = useFetchAll<unknown>(urls)
  const rowsByCode = useMemo(
    () =>
      data?.length === files.length && files.length
        ? areaMeasureMetricRows(
            files.map(({ set }, i) => ({ set, payload: data[i] })),
            boundaryLevel,
          )
        : EMPTY_ROWS,
    [data, files, boundaryLevel],
  )
  return { rowsByCode, loading, error }
}
