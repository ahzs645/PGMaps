import { useState } from 'react'
import type { SatelliteGrid } from '../imagery/satelliteGrid'
import { precedingScan, sameFootprint } from './change'

/** Retain only already loaded live crops, at most 6 × 256 KiB per view.
 * A null frame while seeking hides the comparison but keeps scan history.
 * Bind history to the refresh and footprint before rendering a new pair. */
export function usePreviousCloudScan(current: SatelliteGrid | null, refreshKey: number) {
  const [history, remember] = useState<{ scans: SatelliteGrid[]; refreshKey: number }>({ scans: [], refreshKey })
  const latest = history.scans[0]
  const reset = history.refreshKey !== refreshKey || (current && latest && !sameFootprint(current, latest))
  const scans = reset ? [] : history.scans
  if (reset || (current && (latest?.time !== current.time || latest.sourceUrl !== current.sourceUrl))) {
    remember({
      refreshKey,
      scans: current ? [current, ...scans.filter((scan) => scan.time !== current.time).slice(0, 5)] : [],
    })
  }
  return current ? (scans.find((scan) => precedingScan(current, scan)) ?? null) : null
}
