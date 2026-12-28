import { areaLookup } from '@/lib/geo/areaLookup'
import { regions, type AreaLevel } from '@/lib/mapApps/boundaries'
import type { Place } from '@/lib/mapApps/places'
import { WATER_AREA_NOTES, WATER_AREA_PAINT, waterAreaFill } from '@/maps/pgdata/water/areas'
import type { WaterView } from './useWater'

type Shape = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>

/** Boundaries ready to count in. The lookup remembers each place, so a filter counts again without testing one twice. */
export function waterRegions(outlines: readonly Place[]) {
  const shapes = outlines.flatMap(({ geometry }, row): { row: number; feature: Shape }[] =>
    geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon'
      ? [{ row, feature: { type: 'Feature', geometry, properties: {} } }]
      : [],
  )
  return {
    outlines: shapes.map(({ row }) => outlines[row]),
    shapes: shapes.map(({ feature }) => feature),
    at: areaLookup(shapes.map(({ feature }) => feature)),
  }
}

/** The website's areas shaded by what the map lists in them: facilities, or the notices of the kinds on show. */
export function waterOverlay(
  { outlines, shapes, at }: ReturnType<typeof waterRegions>,
  level: AreaLevel,
  places: readonly Place[],
  view: WaterView,
) {
  const counts = shapes.map(() => ({ facilities: 0, notices: 0 }))
  for (const { geometry, facts } of places) {
    if (geometry?.type !== 'Point' || !facts?.water || facts.water.misplaced) continue
    for (const area of at(geometry.coordinates[0], geometry.coordinates[1])) {
      counts[area].facilities++
      counts[area].notices += facts.water.kinds?.length ?? 0
    }
  }
  const max = Math.max(0, ...counts.map((count) => count[view]))
  const listed = (n: number) => (n ? n.toLocaleString() : 'None listed')
  const label = view === 'notices' ? 'Active notices' : 'Facilities'
  const areas = outlines.map(
    (outline, i): Place => ({
      ...outline,
      layer: regions[level].label,
      detail: [
        label + ' · ' + listed(counts[i][view]),
        ...(view === 'notices' ? ['Places with a notice · ' + listed(counts[i].facilities)] : []),
        ...(counts[i][view] ? [] : [WATER_AREA_NOTES[view]]),
        ...outline.detail.map((code) => 'Boundary · ' + code),
      ],
    }),
  )
  const data: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: shapes.map(({ geometry }, row) => ({
      type: 'Feature',
      geometry,
      properties: { row, metricValue: counts[row][view] },
    })),
  }
  return {
    areas,
    data,
    max,
    paint: { ...WATER_AREA_PAINT, fill: waterAreaFill(max) },
    note:
      (max
        ? label + ' · up to ' + max.toLocaleString() + ' per area. Darker blue means more. Tap an area for details. '
        : '') + WATER_AREA_NOTES[view],
  }
}
