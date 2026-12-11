import { useMemo } from 'react'
import { useFetchData } from '@/hooks/useFetchData'

import {
  TRANSIT_STOPS_PATH,
  GTFS_SUMMARY_PATH,
  parseTransitStops,
  parseGtfsSummary,
  type GtfsStopSummary,
} from '../lib/transitStops'
export type { TransitStop } from '../lib/transitStops'

export function useTransitData(enabled = true) {
  const { data: geojson, loading, error } = useFetchData<GeoJSON.FeatureCollection>(TRANSIT_STOPS_PATH, { enabled })
  // GTFS summaries are optional; density and stop-amenity metrics still work without them.
  const { data: gtfs } = useFetchData<unknown>(GTFS_SUMMARY_PATH, { enabled, optional: true })

  const stops = useMemo(
    () =>
      geojson ? parseTransitStops(geojson, gtfs ? parseGtfsSummary(gtfs) : new Map<string, GtfsStopSummary>()) : [],
    [geojson, gtfs],
  )

  return { stops, loading, error }
}
