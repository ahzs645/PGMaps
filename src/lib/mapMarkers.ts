/**
 * The markers standing on each map. MapLibre keeps no list of them, so its entry module (`maplibre-gl-entry.ts`) notes
 * each one here as it is added and removed. Under Vitest, which does not use that entry, every map reads as empty.
 */
import type { Map as MapLibreMap, Marker } from 'maplibre-gl'

const markers = new WeakMap<MapLibreMap, Set<Marker>>()
const standsOn = new WeakMap<Marker, MapLibreMap>()

export function markerRemoved(marker: Marker) {
  const map = standsOn.get(marker)
  if (map) markers.get(map)?.delete(marker)
  standsOn.delete(marker)
}

export function markerAdded(map: MapLibreMap, marker: Marker) {
  markerRemoved(marker)
  let list = markers.get(map)
  if (!list) markers.set(map, (list = new Set()))
  list.add(marker)
  standsOn.set(marker, map)
}

export const markersOf = (map: MapLibreMap): readonly Marker[] => [...(markers.get(map) ?? [])]
