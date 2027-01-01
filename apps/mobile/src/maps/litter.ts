import type { Place, MapBounds } from '@/lib/mapApps/places'
import {
  ALL_CATEGORIES,
  ALL_OBJECTS,
  buildLitterBands,
  formatLitterName,
  formatLitterNames,
  getCategoryColor,
  getDrawnCategory,
  litterIncludes,
  litterWeight,
  type LitterTags,
} from '@/maps/pgdata/litterStyle'
import { writeLitterLink } from '@/lib/mapApps/mapLinks'
import { reportDay } from '@/lib/mapApps/reportRange'
import { withParams } from './mapLink'
import type { Reader } from './source'

export type LitterPlace = Place & { litter?: { properties: LitterTags } }
export const allLitter = { category: ALL_CATEGORIES, object: ALL_OBJECTS }
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((s) => typeof s === 'string') : [])

export async function litterReports(r: Reader) {
  const data = await r.geo('/data/open-litter-map/open_litter_map_pg.geojson.gz')
  const places: LitterPlace[] = data.flatMap(({ geometry, properties: p }) => {
    if (geometry?.type !== 'Point' || !p) return []
    // Leave contributor names, profiles and source IDs out of the mobile layer.
    const properties = {
      categoryNames: strings(p.categoryNames),
      objectNames: strings(p.objectNames),
      litterCount: Number(p.litterCount) || 1,
    }
    const litter = { properties }
    const main = getDrawnCategory(litter, ALL_CATEGORIES)
    return [
      {
        geometry,
        litter,
        title: formatLitterNames(properties.categoryNames, 'Untagged report'),
        layer: 'Reports',
        facts: { day: reportDay(typeof p.datetime === 'string' ? p.datetime : null) },
        legendLabel: formatLitterName(main),
        color: getCategoryColor(main),
        detail: [
          p.datetime ? 'Recorded · ' + p.datetime : '',
          'Objects · ' + formatLitterNames(properties.objectNames),
          'Items · ' + litterWeight(litter),
        ].filter(Boolean),
      },
    ]
  })
  return { places, note: 'OpenLitterMap · Volunteer reports. Density reflects items recorded.' }
}

export function litterView(places: LitterPlace[], selection: typeof allLitter) {
  const { categories } = buildLitterBands(places.flatMap((p) => (p.litter ? [p.litter] : [])))
  // A link may name a tag these reports do not have.
  const category = categories.includes(selection.category) ? selection.category : ALL_CATEGORIES
  const object = places.some((p) => p.litter && litterIncludes(p.litter, category, selection.object))
    ? selection.object
    : ALL_OBJECTS
  const objects = new Set<string>()
  const filtered: LitterPlace[] = []
  for (const p of places) {
    if (!p.litter || !litterIncludes(p.litter, category)) continue
    for (const tag of p.litter.properties.objectNames) objects.add(tag)
    if (!litterIncludes(p.litter, category, object)) continue
    const main = getDrawnCategory(p.litter, category)
    filtered.push(
      category === ALL_CATEGORIES ? p : { ...p, legendLabel: formatLitterName(main), color: getCategoryColor(main) },
    )
  }
  return { categories, objects: [...objects].sort(), filtered, selection: { category, object } }
}

export function litterInView(places: readonly LitterPlace[], bounds?: MapBounds) {
  let reports = 0,
    items = 0
  for (const p of places) {
    if (!p.litter || p.geometry?.type !== 'Point') continue
    const [x, y] = p.geometry.coordinates
    if (bounds && (x < bounds[0] || y < bounds[1] || x > bounds[2] || y > bounds[3])) continue
    reports++
    items += litterWeight(p.litter)
  }
  return { reports, items }
}

export function applyLitterWeights(data: GeoJSON.FeatureCollection, places: readonly LitterPlace[]) {
  for (const f of data.features) {
    if (!f.properties) continue
    const record = places[f.properties.row]?.litter
    f.properties.weight = record ? litterWeight(record) : 1
  }
}
export function litterWebLink(url: string, selection: typeof allLitter, heat: boolean, points = true, hexes = false) {
  return withParams(url, (params) => writeLitterLink(params, { ...selection, heat, points, hexes }))
}
