import { boundsOverlap, featuresBounds, type ViewportBounds } from '../featureBounds'
import { validCamera, type MapCamera } from './links'
import type { Place } from './places'

export type CameraTarget = MapCamera | { bounds: ViewportBounds }

// Fit the actual geometry in MapLibre so rotation, screen shape and the current
// sheet are accounted for. Coincident points have no extent to fit.
// One parcel of Prince George's 30,634 is recorded near Kamloops, and opened the map halfway there.
const STRAY = 0.001
/** The edges of nearly every box: a map opens on its records, not on a stray one. */
function mostly(boxes: readonly ViewportBounds[]): ViewportBounds {
  const drop = Math.ceil(boxes.length * STRAY)
  const edge = (side: 0 | 1 | 2 | 3) => boxes.map((box) => box[side]).sort((a, b) => a - b)
  return [edge(0)[drop], edge(1)[drop], edge(2).at(-1 - drop)!, edge(3).at(-1 - drop)!]
}

export function resultTarget(
  places: readonly Place[],
  zoom: number,
  opening?: ViewportBounds,
): CameraTarget | undefined {
  let extent: ViewportBounds | undefined
  let hasPoint = false
  let hasNearbyShape = false
  let shapes = 0
  const boxes: ViewportBounds[] = []
  for (const { geometry } of places) {
    if (!geometry) continue
    const box = featuresBounds([{ geometry }])
    if (!box) continue
    const [west, south, east, north] = box
    if (!validCamera({ lng: west, lat: south, z: 0 }) || !validCamera({ lng: east, lat: north, z: 0 })) continue
    if (opening && boundsOverlap(box, opening)) {
      // Several basin envelopes can overlap in a view filled by a single
      // polygon. Keep a local view only when at least one shape is close
      // to the current scale (within one zoom level).
      if (geometry.type === 'Point') hasPoint = true
      else {
        shapes++
        if (east - west <= 2 * (opening[2] - opening[0]) && north - south <= 2 * (opening[3] - opening[1]))
          hasNearbyShape = true
      }
    }
    if (opening) boxes.push([west, south, east, north])
    if (!extent) extent = box
    else {
      extent[0] = Math.min(extent[0], west)
      extent[1] = Math.min(extent[1], south)
      extent[2] = Math.max(extent[2], east)
      extent[3] = Math.max(extent[3], north)
    }
  }
  if (!extent) return
  if (boxes.length >= 1000) extent = mostly(boxes)
  const [west, south, east, north] = extent
  if (opening && (hasPoint || (shapes > 1 && hasNearbyShape))) {
    // When returning from a regional map, a whole city's results can
    // occupy a few pixels. Fit them if both spans are under a quarter.
    if (
      (west === east && south === north) ||
      (east - west) * 4 >= opening[2] - opening[0] ||
      (north - south) * 4 >= opening[3] - opening[1]
    )
      return
  }
  if (west === east && south === north) return { lng: west, lat: south, z: Math.max(15, zoom) }
  return { bounds: extent }
}

// MapLibre reports the first zoom at which a cluster splits. If the
// renderer has discarded the cluster, still make forward progress.
export function clusterZoom(current: number, expansion?: number) {
  const target =
    expansion !== undefined && Number.isFinite(expansion) && expansion > current ? expansion : Math.floor(current) + 1
  return Math.min(22, target)
}
