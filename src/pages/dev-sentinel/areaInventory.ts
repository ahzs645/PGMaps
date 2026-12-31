import polygonClipping from 'polygon-clipping'
import proj4 from 'proj4'
import { parseVriVolumeProperties } from '@/lib/forestry/vriVolume'
import { BC_ALBERS } from '@/lib/geo/projectedCrs'
import { bboxOf, multiPolygonArea, squareMetresToHa, toMultiPolygon } from '../dev-avast/geometry'
import type { MultiPolygonCoords } from '../dev-avast/types'
import { MAX_VEGETATION_QUERY_DEGREES, vegetationQueryUrl } from '../dev-forestry/bcVegetationInventory'

type Area = GeoJSON.Polygon | GeoJSON.MultiPolygon
type YearRange = [number, number] | null

/** The inventory describes the leading species. Each projected mean has its own
 * area of support. Year ranges include excluded treed stands so old data is visible. */
export interface AreaInventory {
  areaHa: number
  mappedHa: number
  treedHa: number
  /** Treed area with missing/inconsistent dates or reference year at or before the event. */
  staleHa: number
  referenceYears: YearRange
  projectedYears: YearRange
  heightMeters: number | null
  heightHa: number
  ageYears: number | null
  ageHa: number
}

const albers = proj4('EPSG:4326', BC_ALBERS)
const maxFeatures = 500
const fields = 'GEOMETRY,FEATURE_ID,BCLCS_LEVEL_2,REFERENCE_YEAR,PROJECTED_DATE,PROJ_AGE_1,PROJ_HEIGHT_1'

function project(geometry: MultiPolygonCoords) {
  return geometry.map((polygon) => polygon.map((ring) => ring.map((point) => albers.forward(point))))
}

function years(values: number[]): YearRange {
  return values.length ? [Math.min(...values), Math.max(...values)] : null
}

function year(value: number | null) {
  return value !== null && Number.isInteger(value) && value >= 1800 && value <= new Date().getUTCFullYear()
    ? value
    : null
}

function summarize(
  target: MultiPolygonCoords,
  eventYear: number | null,
  features: GeoJSON.Feature<Area>[],
): AreaInventory {
  const areaHa = squareMetresToHa(multiPolygonArea(target))
  const references: number[] = [],
    projections: number[] = []
  const pieces: MultiPolygonCoords[] = []
  let mappedHa = 0,
    treedHa = 0,
    staleHa = 0,
    heightHa = 0,
    ageHa = 0,
    heightSum = 0,
    ageSum = 0
  for (const feature of features) {
    if (
      !feature?.properties ||
      !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type) ||
      !feature.geometry.coordinates?.length
    )
      throw Error('Incomplete VRI polygon.')
    const clipped = polygonClipping.intersection(target, project(toMultiPolygon(feature.geometry)))
    const ha = squareMetresToHa(multiPolygonArea(clipped))
    if (!ha) continue
    pieces.push(clipped)
    mappedHa += ha
    const stand = parseVriVolumeProperties(feature.properties)
    if (!stand.treed) continue
    treedHa += ha

    // Projecting pre-harvest trees forward does not establish that they survived.
    // A reference year alone cannot order two events within the same year.
    const reference = year(stand.referenceYear)
    const projected = year(Number(stand.projectedDate?.split('-')[0]))
    if (reference) references.push(reference)
    if (projected) projections.push(projected)
    if (!reference || !projected || projected < reference || (eventYear !== null && reference <= eventYear)) {
      staleHa += ha
      continue
    }
    if (stand.heightMeters !== null) {
      heightHa += ha
      heightSum += ha * stand.heightMeters
    }
    if (stand.ageYears !== null) {
      ageHa += ha
      ageSum += ha * stand.ageYears
    }
  }
  // VRI rank 1 should partition the landscape. Refuse duplicate coverage even
  // when unmapped land elsewhere would keep the total below the selected area.
  if (pieces.length > 1) {
    const covered = polygonClipping.union(pieces[0], ...pieces.slice(1))
    if (mappedHa - squareMetresToHa(multiPolygonArea(covered)) > 1e-6) throw Error('Overlapping VRI polygons.')
  }
  return {
    areaHa,
    mappedHa,
    treedHa,
    staleHa,
    referenceYears: years(references),
    projectedYears: years(projections),
    heightMeters: heightHa ? heightSum / heightHa : null,
    heightHa,
    ageYears: ageHa ? ageSum / ageHa : null,
    ageHa,
  }
}

/** WGS84 input, full-resolution VRI geometry, intersections in equal-area BC Albers.
 * A failed or capped request is distinct from a successful query with no coverage. */
export async function fetchAreaInventory(
  geometry: Area,
  eventYear: number | null,
  signal: AbortSignal,
): Promise<AreaInventory> {
  signal.throwIfAborted()
  const polygons = toMultiPolygon(geometry)
  const bounds = bboxOf(polygons)
  const [west, south, east, north] = bounds
  if (!(west >= -140 && east <= -114 && south >= 48 && north <= 60.1 && west < east && south < north))
    throw Error('VRI requires a polygon in British Columbia.')
  // The shared URL builder clamps larger requests. An area summary must not silently crop.
  if (Math.max(east - west, north - south) > MAX_VEGETATION_QUERY_DEGREES)
    throw Error('Select a smaller area for the vegetation inventory.')
  const target = polygonClipping.union(project(polygons))
  if (!(multiPolygonArea(target) > 0)) throw Error('The selected polygon has no area.')
  const url = new URL(vegetationQueryUrl(bounds, { maxFeatures }))
  url.searchParams.set('propertyName', fields)
  const response = await fetch(url.href, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) })
  if (!response.ok) throw Error(`DataBC VRI returned HTTP ${response.status}.`)
  const data = await response.json()
  signal.throwIfAborted()
  const crs = data?.crs?.properties?.name
  if (crs && !/:(4326|CRS84)$/.test(crs)) throw Error('Unexpected VRI coordinate system.')
  if (!Array.isArray(data?.features) || data.exceptions || data.error) throw Error('Invalid VRI response.')
  if (
    data.features.length >= maxFeatures ||
    (data.numberMatched != null && Number(data.numberMatched) !== data.features.length)
  )
    throw Error('Incomplete VRI coverage. Select a smaller area.')
  return summarize(target, eventYear, data.features)
}
