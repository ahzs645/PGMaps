import type { PublicationSource } from '@/features/publication/model'
import { inferAttributes } from '@/lib/featureAttributes'
import { buildSizeStyle } from '@/lib/layerStyle'
import type { ResearchRecordsLocation } from './researchRecordsTypes'
import type { ResearchRecordsAdapterData } from './useResearchRecordsAdapter'

/** Export the filtered places before display clustering, never individual records or regional tags. */
export function researchPublicationSources(
  title: string,
  points: ResearchRecordsAdapterData['locationGeoJSON'],
  locations: Pick<ResearchRecordsLocation, 'id' | 'coordinateSource'>[],
  decade: number | null,
): PublicationSource[] {
  const origins = new Map(locations.map((place) => [place.id, place.coordinateSource]))
  const features = points.features.map(({ geometry, properties: { id, name, count, dominantType } }) => ({
    type: 'Feature' as const,
    geometry,
    properties: { id, name, count, dominantType, coordinateSource: origins.get(id) ?? null },
  }))
  const counts = features.map((f) => f.properties.count)
  const color = '#17668a'
  let style = buildSizeStyle('count', counts, 'point', { color })
  // A large tie at the minimum can collapse all quantiles into one symbol.
  if (style?.type === 'size' && style.min !== style.max && !style.breaks.length)
    style = buildSizeStyle('count', counts, 'point', { color, classes: 2, classification: 'equal-interval' })
  if (!style) return []
  const links = counts.reduce((sum, count) => sum + count, 0)
  const positions = new Set(features.map((f) => f.geometry.coordinates.join(','))).size
  const overlap =
    positions < features.length
      ? ` Symbols overlap where places share coordinates (${positions} distinct ${positions === 1 ? 'position' : 'positions'}).`
      : ''
  const osm = features.some((f) => f.properties.coordinateSource === 'nominatim_osm')
  const note =
    (osm ? ' · © OpenStreetMap contributors' : '') +
    ` · ${links} mapped ${links === 1 ? 'link' : 'links'}. Records can link to multiple places. Coordinates may be proxies.`
  return [
    {
      id: 'research-locations',
      name: 'Research locations' + (decade === null ? '' : ` · ${decade}s`),
      credit: title.slice(0, 160 - note.length) + note,
      geometry: 'point',
      features,
      skipped: locations.length - features.length,
      attributes: inferAttributes(features, [
        { key: 'name', label: 'Place' },
        { key: 'count', label: 'Record links per place' },
        { key: 'dominantType', label: 'Most common record type' },
      ]),
      style,
      styleNote:
        'Symbol size shows record links at each place. Regional-only records and records without a mapped place are excluded.' +
        overlap,
    },
  ]
}
