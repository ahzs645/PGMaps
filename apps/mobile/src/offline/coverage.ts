import booleanIntersects from '@turf/boolean-intersects'
import { streetEstimate } from './estimate'
import { boundsFor, cameraFor, type Place } from '@/lib/mapApps/places'
import {
  MAX_TILES,
  firstZoom,
  planTiles,
  selectArea,
  validateView,
  type Detail,
  type Selection,
  type View,
} from './area'

export const bcOverview: View = {
  bounds: [-139.1, 48.2, -114, 60.1],
  camera: { lng: -126.55, lat: 54.15, z: 4 },
}

function withBoundary(input: Selection, area: Place) {
  const polygon = area.geometry
  if (!polygon || (polygon.type !== 'Polygon' && polygon.type !== 'MultiPolygon')) throw Error('Choose a polygon.')
  const bounds = boundsFor(polygon)
  const camera = cameraFor(polygon)
  if (!bounds || !camera) throw Error('This area has no usable coordinates.')
  validateView({ bounds, camera })
  return { ...input, polygon, bounds, camera, coverage: area.title.slice(0, 160) }
}

// Gather the extent in one pass without combining every feature into a second
// large GeoJSON object. Pad point and straight-line extents into valid views.
export function datasetView(records: Place[]): View | undefined {
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  for (const place of records) {
    const box = place.geometry && boundsFor(place.geometry)
    if (!box) continue
    west = Math.min(west, box[0])
    south = Math.min(south, box[1])
    east = Math.max(east, box[2])
    north = Math.max(north, box[3])
  }
  if (!Number.isFinite(west)) return
  const dx = Math.max(0.001, (east - west) * 0.05)
  const dy = Math.max(0.001, (north - south) * 0.05)
  const bounds: View['bounds'] = [
    Math.max(-180, west - dx),
    Math.max(-85.051129, south - dy),
    Math.min(180, east + dx),
    Math.min(85.051129, north + dy),
  ]
  const camera = cameraFor({
    type: 'MultiPoint',
    coordinates: [
      [bounds[0], bounds[1]],
      [bounds[2], bounds[3]],
    ],
  })
  return camera ? { camera, bounds } : undefined
}

export function dataCoverage(
  input: Selection,
  records: Place[],
  scope: 'dataset' | 'view' | Place,
  filtered = false,
): Selection {
  if (scope === 'view')
    return {
      ...selectArea({ bounds: input.bounds, camera: input.camera }, input.mode, records, input.note),
      versions: input.versions,
    }
  if (scope === 'dataset') {
    const extent = datasetView(records)
    return {
      ...input,
      ...extent,
      places: records,
      coverage: filtered ? 'Filtered results' : 'Entire dataset',
      reason: records.length ? undefined : 'No matching records. Clear the filters to include data.',
    }
  }
  const selected = withBoundary(input, scope)
  // A bounding box narrows candidates cheaply. Check the real geometry so
  // holes stay empty and crossing lines and islands are included in full.
  const candidates = selectArea(selected, input.mode, records).places
  const places = candidates.filter((p) => p.geometry && booleanIntersects(p.geometry, selected.polygon))
  return { ...selected, places, reason: places.length ? undefined : 'No matching records in this boundary.' }
}

// The basemap and the data snapshot are independent. Do not widen a filtered
// dataset or replace a chapter's saved layers when choosing another outline.
export function planCoverage(input: Selection, area?: Place, preferred?: Detail) {
  const selection = area ? withBoundary(input, area) : input
  const at = (detail: Detail) => planTiles(selection.bounds, detail, selection.polygon)
  let zoom: Detail = preferred ?? 14
  let plan = at(zoom)
  if (!preferred && plan.count > MAX_TILES) {
    zoom = 12
    plan = at(zoom)
    if (plan.count > MAX_TILES) {
      zoom = 9
      plan = at(zoom)
    }
  }
  const camera = selection.camera
  return {
    selection: camera.z < firstZoom(zoom) ? { ...selection, camera: { ...camera, z: firstZoom(zoom) } } : selection,
    zoom,
    count: plan.count,
    basemapBytes: streetEstimate(plan.tiles),
  }
}
