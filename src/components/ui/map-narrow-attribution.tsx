import { useEffect } from 'react'
import { useMap } from '@pgmaps/geo-toolkit/map/map'
import { keepAttributionFoldedWhenNarrow } from './map-attribution'

/**
 * Rendered by the application's `Map` and `SharedMap` inside every map: on a narrow map (a phone)
 * the credits start folded behind MapLibre's ⓘ (`keepAttributionFoldedWhenNarrow`).
 */
export function MapNarrowAttribution() {
  const { map } = useMap()
  useEffect(() => (map ? keepAttributionFoldedWhenNarrow(map) : undefined), [map])
  return null
}
