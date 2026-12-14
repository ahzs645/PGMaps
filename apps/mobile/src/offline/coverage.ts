import { streetEstimate } from './estimate'
import { boundsFor, cameraFor, type Place } from '@/lib/mapApps/places'
import { MAX_TILES, MIN_ZOOM, planTiles, type Detail, type Selection } from './area'

// The basemap and the data snapshot are independent. Do not widen a filtered
// dataset or replace a chapter's saved layers when choosing another outline.
export function planCoverage(input: Selection, area?: Place, preferred?: Detail) {
  let selection = input
  if (area) {
    const polygon = area.geometry
    if (!polygon || (polygon.type !== 'Polygon' && polygon.type !== 'MultiPolygon')) throw Error('Choose a polygon.')
    const bounds = boundsFor(polygon),
      camera = cameraFor(polygon)
    if (!bounds || !camera) throw Error('This area has no usable coordinates.')
    selection = {
      ...input,
      polygon,
      bounds,
      camera: { ...camera, z: Math.max(MIN_ZOOM, camera.z) },
      coverage: area.title.slice(0, 160),
    }
  }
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
  return { selection, zoom, count: plan.count, basemapBytes: streetEstimate(plan.tiles) }
}
