import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import { fetchJson } from '@/lib/fetchJson'
import type { Shape } from '@/lib/geo/albersOverlay'
import publishedMapUrl from '../../../../packages/legal-rules/spatial/prince-george-schedule-k.geojson.gz?url'
import { boundsOf, extentsIntersect, type Extent } from './cityLayers'
import { AREA_EPSILON, alignmentTolerance, measure } from './measure'
import { HOUSING_SOURCES } from './sources'

const mapIndex = HOUSING_SOURCES.citySchedule.url.split('#')[0]
type PublishedFeature = GeoJSON.Feature<Shape, { kind: 'eligible' | 'neatline'; page: number }>
interface PublishedMap {
  source: { url: string; sheets: { page: number }[] }
  features: PublishedFeature[]
}

export interface ScheduleKResult {
  coverage: 'full' | 'partial' | 'outside'
  overlap: 'mapped' | 'small' | 'edge' | 'none'
  squareMetres: number
  geometry: Shape | null
  pages: number[]
}

export const scheduleKSheet = (page: number) => ({
  label: `Schedule K · sheet ${page - 236}`,
  url: `${mapIndex}#page=${page}`,
})

export async function readScheduleK(signal: AbortSignal): Promise<PublishedFeature[]> {
  const data = await fetchJson<PublishedMap>(publishedMapUrl, signal)
  if (data.source?.url !== mapIndex || data.source.sheets.length !== 10 || !Array.isArray(data.features)) {
    throw new Error('The Schedule K extract does not match the cited map edition.')
  }
  return data.features
}

export function assessScheduleK(
  footprint: Geometry,
  extent: Extent,
  parcelArea: number,
  features: PublishedFeature[],
): ScheduleKResult {
  // Filter individual parts before projecting so a parcel only measures nearby fills.
  const nearby = features.flatMap((feature) => {
    const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates
    return polygons.flatMap((coordinates) => {
      const geometry: Shape = { type: 'Polygon', coordinates }
      return extentsIntersect(boundsOf(geometry), extent)
        ? [{ ...feature, geometry, properties: { ...feature.properties, sheet: String(feature.properties.page) } }]
        : []
    })
  })
  const coverage = measure(
    footprint,
    nearby.filter(({ properties }) => properties.kind === 'neatline'),
    'sheet',
  )
  const eligible = measure(
    footprint,
    nearby.filter(({ properties }) => properties.kind === 'eligible'),
    'sheet',
  )
  return {
    coverage:
      coverage.squareMetres <= AREA_EPSILON
        ? 'outside'
        : parcelArea - coverage.squareMetres > alignmentTolerance(parcelArea)
          ? 'partial'
          : 'full',
    overlap:
      eligible.squareMetres > alignmentTolerance(parcelArea)
        ? 'mapped'
        : eligible.squareMetres > AREA_EPSILON
          ? 'small'
          : eligible.contacts
            ? 'edge'
            : 'none',
    squareMetres: eligible.squareMetres,
    geometry: eligible.geometry,
    pages: (eligible.labels.length ? eligible.labels : coverage.labels)
      .map(({ name }) => Number(name))
      .sort((a, b) => a - b),
  }
}
