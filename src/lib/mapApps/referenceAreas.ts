import { regions, type AreaLevel } from './boundaries'
import { boundsFor, type Place } from './places'
import { distanceKmToGeometry } from './proximity'

export function referencePlaces(features: GeoJSON.Feature[], level: AreaLevel): Place[] {
  const area = regions[level]
  return features.flatMap(({ properties: p, geometry }) => {
    if (!p || !geometry || !(geometry.type === 'Polygon' || geometry.type === 'MultiPolygon')) return []
    return [{ geometry, title: String(p[area.name] ?? p[area.id]), layer: area.label, detail: [String(p[area.id])] }]
  })
}

/** A station on a shared edge belongs to the first matching polygon, as on the web. */
export function referenceShapes(areas: Place[], stations?: Place[]) {
  const counts = areas.map(() => 0)
  if (stations) {
    const boxes = areas.map((p) => p.geometry && boundsFor(p.geometry))
    for (const { geometry: g } of stations) {
      if (g?.type !== 'Point') continue
      const [lng, lat] = g.coordinates
      const i = boxes.findIndex(
        (box, i) =>
          box &&
          lng >= box[0] &&
          lng <= box[2] &&
          lat >= box[1] &&
          lat <= box[3] &&
          distanceKmToGeometry({ lng, lat }, areas[i].geometry!) === 0,
      )
      if (i >= 0) counts[i]++
    }
  }
  const data: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: areas.map((p, i) => ({
      type: 'Feature',
      geometry: p.geometry!,
      properties: { colorValue: counts[i] },
    })),
  }
  return {
    data,
    max: stations ? Math.max(0, ...counts) : undefined,
    areas: stations ? areas.map((p, i) => ({ ...p, detail: [counts[i] + ' sensors', ...p.detail] })) : areas,
  }
}
