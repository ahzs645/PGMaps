import type { PhotoMask } from '../../../../src/lib/fieldNotes/photoSheet'
import type { HitBuffer } from '../../../../src/pages/dev-forestry/photoHitBuffer'
import { preparePolygons, type PolygonGeometry } from '../../../../src/pages/dev-forestry/visibility'

/** Rasterise only the camera's first terrain hit. An outline alone cannot establish which side is visible. */
export function visiblePhotoMask(hits: HitBuffer, features: GeoJSON.Feature[]): PhotoMask | undefined {
  const polygons: PolygonGeometry[] = [],
    owners: number[] = []
  features.forEach(({ geometry }, index) => {
    if (geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon') {
      polygons.push(geometry)
      owners.push(index)
    }
  })
  if (!polygons.length) return
  const prepared = preparePolygons(polygons)
  const { width, height, lng, lat } = hits
  const spans: PhotoMask['spans'] = []
  for (let y = 0; y < height; y++) {
    let left = 0,
      previous = -1
    for (let x = 0; x <= width; x++) {
      const k = y * width + x
      const at = x < width && Number.isFinite(lng[k]) && Number.isFinite(lat[k]) ? prepared.indexAt(lng[k], lat[k]) : -1
      if (at === previous) continue
      if (previous >= 0) spans.push([y, left, x, owners[previous]])
      left = x
      previous = at
    }
  }
  return spans.length ? { width, height, spans } : undefined
}
