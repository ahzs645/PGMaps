import { useEffect } from 'react'
import { useMap } from '@pgmaps/geo-toolkit/map/map'
import { keepAttributionFoldedWhenNarrow } from './map-attribution'
import { keepCreditsBesideLegend } from './map-credits-row'

/**
 * Rendered by the application's `Map` and `SharedMap` inside every map: on a narrow map (a phone)
 * the credits start folded behind MapLibre's ⓘ (`keepAttributionFoldedWhenNarrow`), and on every map
 * they sit beside a legend rather than under it (`keepCreditsBesideLegend`).
 */
export function MapNarrowAttribution() {
  const { map } = useMap()
  useEffect(() => (map ? keepAttributionFoldedWhenNarrow(map) : undefined), [map])
  useEffect(() => (map ? keepCreditsBesideLegend(map.getContainer()) : undefined), [map])
  return null
}
