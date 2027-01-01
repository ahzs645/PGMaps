/**
 * DataBC field parsing and live harvest/forest-cover queries. Visual sensitivity
 * units are read live from the WFS (`buildInventoryWfsUrl`, read by
 * visualInventoryQuery.ts); the ArcGIS query below stops at 10,000 of the
 * 60,499 polygons and remains only for source checks and its tests. A
 * sensitivity unit is a candidate boundary, not an automatically verified
 * viewpoint-specific assessment landform.
 */

import { BC_HARVEST_SERVICE } from '@/lib/forestry/bcHarvest'
import { inventoryFetch } from '@/lib/offline/inventoryCopies'
import { copyReadAt } from '@/lib/offline/keptReads'
import type { CanopyStand } from './canopy'
import type { PolygonGeometry } from './visibility'
import type { VacRating, VisualQualityClassId } from './vqo'

export const BC_VISUAL_SERVICE =
  'https://delivery.maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_forest_vegetation/MapServer'

/** Layer ids inside that map service. */
export const BC_VISUAL_LAYERS = {
  /** Visual sensitivity units — carries the established VQO, VAC, and VSC together. */
  sensitivityUnits: 6,
  establishedVqo: 14,
  scenicAreas: 28,
  /**
   * Harvested Areas of BC (Consolidated Cutblocks) in this service: a stale partial copy, kept only for
   * reference. Cutblocks are read from the current service's layer 543 (`BC_HARVEST_SERVICE`).
   */
  harvestedAreas: 4,
  /**
   * RESULTS forest cover — carries a real species height and crown closure for
   * the ground it covers. Note it covers *managed openings* only: there is no
   * province-wide live canopy layer in this service (layer 22 is the VRI
   * **Dead** layer, standing dead timber, which is not what screens a view).
   * Full-landscape canopy needs VRI rank-1 through the bcdatamapper pipeline.
   */
  forestCover: 27,
} as const

export const BC_VISUAL_ATTRIBUTION =
  '<a href="https://catalogue.data.gov.bc.ca/" target="_blank" rel="noreferrer">BC Visual Landscape Inventory</a> (DataBC)'

/**
 * Full-resolution sensitivity units run to ~110 KB per polygon, which is far
 * more shape than a screening map can use. Generalising server-side cuts a
 * Prince George-sized query from ~7 MB to under 100 KB.
 */
const DEFAULT_SIMPLIFY_DEGREES = 0.0008

/** The service caps a single response at 1000 records. */
const MAX_RECORDS = 1000

const VQO_CODE_TO_CLASS: Record<string, VisualQualityClassId> = {
  P: 'preservation',
  R: 'retention',
  PR: 'partial-retention',
  M: 'modification',
  MM: 'maximum-modification',
}

const VAC_CODE_TO_RATING: Record<string, VacRating> = {
  L: 'low',
  M: 'medium',
  H: 'high',
}

/** `REC_EVQO_CODE` / `REC_RVQC_CODE` to a class, or null when unrated. */
export function visualQualityClassForCode(code: unknown): VisualQualityClassId | null {
  if (typeof code !== 'string') return null
  return VQO_CODE_TO_CLASS[code.trim().toUpperCase()] ?? null
}

/**
 * `REC_VAC_FINAL_VALUE_CODE` to a rating. Note the collision in the raw data:
 * `M` is medium here but modification in the objective field, so the two are
 * never read through the same table.
 */
export function vacRatingForCode(code: unknown): VacRating | null {
  if (typeof code !== 'string') return null
  return VAC_CODE_TO_RATING[code.trim().toUpperCase()] ?? null
}

export type BcSensitivityUnit = {
  /**
   * Stable unique key, from the layer's `OBJECTID`. `VLI_POLYGON_NO` is *not*
   * unique province-wide — six separate polygons carry number 968 — so it
   * cannot be used to identify a feature.
   */
  id: string
  /** `VLI_POLYGON_NO`, the inventory's own label for the unit. */
  polygonNumber: string
  name: string
  /** Established objective, or null where none has been set. */
  objectiveId: VisualQualityClassId | null
  /** Recommended class from the inventory, used where nothing is established. */
  recommendedId: VisualQualityClassId | null
  vac: VacRating | null
  /** Visual sensitivity class: 1–5, or a code such as `W` or `NVS`. */
  vsc: string | null
  /**
   * Existing visual condition as the inventory codes it (`REC_EVC_FINAL_VALUE_CODE`: P, R, PR, M,
   * MM). Read from the WFS only; absent on units from other reads.
   */
  evc?: string | null
  /** The inventory's own visual sensitivity unit number (`VSU_NUMBER`), where it has one. */
  vsuNumber?: string | null
  /**
   * The date the inventory last updated the record (`UPDATE_DATE`, YYYY-MM-DD): the layer's only date, so the report
   * prints it as the record's update date. Read from the WFS only; absent on units from other reads.
   */
  updated?: string | null
  scenicArea: boolean
  rationale: string | null
  geometry: PolygonGeometry
}

export type Bounds = [number, number, number, number]

export type InventoryQueryOptions = {
  /** Geometry generalisation in degrees; 0 asks for full resolution. */
  simplifyDegrees?: number
  maxRecords?: number
}

/** ArcGIS REST query URL for a bbox, asking for GeoJSON back. */
export function buildInventoryQueryUrl(
  layerId: number,
  bounds: Bounds,
  { simplifyDegrees = DEFAULT_SIMPLIFY_DEGREES, maxRecords = MAX_RECORDS }: InventoryQueryOptions = {},
): string {
  const parameters = new URLSearchParams({
    geometry: bounds.join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: [
      'OBJECTID',
      'VLI_POLYGON_NO',
      'REC_EVQO_CODE',
      'REC_RVQC_CODE',
      'REC_VAC_FINAL_VALUE_CODE',
      'REC_VSC_FINAL_VALUE_CODE',
      'SCENIC_AREA_IND',
      'VLI_LABEL',
      'RATIONALE',
    ].join(','),
    returnGeometry: 'true',
    resultRecordCount: String(maxRecords),
    f: 'geojson',
  })
  if (simplifyDegrees > 0) parameters.set('maxAllowableOffset', String(simplifyDegrees))
  return `${BC_VISUAL_SERVICE}/${layerId}/query?${parameters.toString()}`
}

/**
 * Widest area worth asking for in one go. A province-wide view would return a
 * thousand generalised polygons and still be truncated, which is slow and
 * answers nothing useful — the question is always about one place.
 */
export const MAX_QUERY_SPAN_DEGREES = 1.5

/**
 * Shrinks a bbox around its centre when it is too wide to query usefully.
 * A box already inside the cap is returned untouched rather than rebuilt from
 * its centre, which would drift its edges by a rounding error for nothing.
 */
export function clampQueryBounds(bounds: Bounds, maxSpan = MAX_QUERY_SPAN_DEGREES): Bounds {
  const [minLng, minLat, maxLng, maxLat] = bounds
  if (maxLng - minLng <= maxSpan && maxLat - minLat <= maxSpan) return bounds

  const centreLng = (minLng + maxLng) / 2
  const centreLat = (minLat + maxLat) / 2
  const halfLng = Math.min(maxSpan, maxLng - minLng) / 2
  const halfLat = Math.min(maxSpan, maxLat - minLat) / 2
  return [centreLng - halfLng, centreLat - halfLat, centreLng + halfLng, centreLat + halfLat]
}

/**
 * The box *Look up this view* reads: the map view together with the active landform's bounds, so the existing
 * openings read cover the landform the run measures even when part of it is off screen (a read that stops short of
 * it leaves the run's existing disturbance `partial`). Capped at `maxSpan` a side like `clampQueryBounds`; when the
 * union is wider, the cap-sized window keeps the whole landform and sits as near the view's centre as that allows.
 * A landform wider than the cap is read round its own centre.
 */
export function lookupQueryBounds(view: Bounds, landform: Bounds | null, maxSpan = MAX_QUERY_SPAN_DEGREES): Bounds {
  if (!landform) return clampQueryBounds(view, maxSpan)
  const axis = (viewLo: number, viewHi: number, landLo: number, landHi: number): [number, number] => {
    const lo = Math.min(viewLo, landLo),
      hi = Math.max(viewHi, landHi)
    if (hi - lo <= maxSpan) return [lo, hi]
    if (landHi - landLo > maxSpan) {
      const centre = (landLo + landHi) / 2
      return [centre - maxSpan / 2, centre + maxSpan / 2]
    }
    // The cap-sized window nearest the view's centre that still holds the whole landform.
    const start = Math.min(landLo, Math.max(landHi - maxSpan, (viewLo + viewHi) / 2 - maxSpan / 2))
    return [start, start + maxSpan]
  }
  const [west, east] = axis(view[0], view[2], landform[0], landform[2])
  const [south, north] = axis(view[1], view[3], landform[1], landform[3])
  return [west, south, east, north]
}

/**
 * DataBC's WFS layer of the same inventory. The ArcGIS layer above stops at
 * 10,000 of its 60,499 polygons (its count reports exactly 10,000, and Purden
 * Lake returns none), and the bcdatamapper snapshot was built from it, so the
 * WFS is the one complete source.
 */
export const VLI_WFS_LAYER = 'WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY'
export const VLI_WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'
/** Rows asked for at once; a page at the cap is reported as truncated. */
export const VLI_WFS_MAX_FEATURES = 3000

/**
 * The WFS request for the units in a bbox, at full resolution. The box goes in
 * `CQL_FILTER` (longitude first), never `bbox` (latitude first under WFS 2.0),
 * and `propertyName` stays narrow: the layer has over 60 attributes.
 */
export function buildInventoryWfsUrl(bounds: Bounds): string {
  const [west, south, east, north] = clampQueryBounds(bounds)
  const parameters = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeName: VLI_WFS_LAYER,
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    count: String(VLI_WFS_MAX_FEATURES),
    propertyName: [
      'OBJECTID',
      'VLI_POLYGON_NO',
      'REC_EVQO_CODE',
      'REC_RVQC_CODE',
      'REC_VAC_FINAL_VALUE_CODE',
      'REC_VSC_FINAL_VALUE_CODE',
      'REC_EVC_FINAL_VALUE_CODE',
      'VSU_NUMBER',
      'UPDATE_DATE',
      'RATIONALE',
      'GEOMETRY',
    ].join(','),
    CQL_FILTER: `BBOX(GEOMETRY,${west},${south},${east},${north},'EPSG:4326')`,
  })
  return `${VLI_WFS}?${parameters.toString()}`
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Turns the service's GeoJSON into the shape this page works in. */
export function parseSensitivityUnits(payload: unknown): BcSensitivityUnit[] {
  const collection = payload as { features?: unknown }
  if (!Array.isArray(collection?.features)) return []

  return collection.features.flatMap((entry, index): BcSensitivityUnit[] => {
    const feature = entry as { geometry?: unknown; properties?: Record<string, unknown> }
    const geometry = feature.geometry as PolygonGeometry | undefined
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return []

    const properties = feature.properties ?? {}
    const polygonNumber = String(properties.VLI_POLYGON_NO ?? '').trim()
    if (!polygonNumber) return []

    // OBJECTID is the only unique key here; fall back to position so a feature
    // is still selectable if the service ever omits it.
    const id = String(properties.OBJECTID ?? '').trim() || `${polygonNumber}-${index}`
    const objectiveId = visualQualityClassForCode(properties.REC_EVQO_CODE)
    return [
      {
        id,
        polygonNumber,
        name: `VLI ${polygonNumber}`,
        objectiveId,
        recommendedId: visualQualityClassForCode(properties.REC_RVQC_CODE),
        vac: vacRatingForCode(properties.REC_VAC_FINAL_VALUE_CODE),
        vsc: text(properties.REC_VSC_FINAL_VALUE_CODE),
        evc: text(properties.REC_EVC_FINAL_VALUE_CODE),
        // 0 is the layer's "no VSU" (the unit is then known by its VLI polygon number), never unit 0.
        vsuNumber:
          properties.VSU_NUMBER == null || Number(properties.VSU_NUMBER) === 0
            ? null
            : text(String(properties.VSU_NUMBER)),
        // GeoServer writes an xsd:date as "2010-08-01Z": keep the day.
        updated: text(properties.UPDATE_DATE)?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null,
        scenicArea: text(properties.SCENIC_AREA_IND)?.toUpperCase() === 'Y',
        rationale: text(properties.RATIONALE),
        geometry,
      },
    ]
  })
}

export type InventoryQueryResult = {
  units: BcSensitivityUnit[]
  /** True when the service hit its record cap, so the area holds more. */
  truncated: boolean
  /** Set when the service could not be reached and this is a kept copy: when that copy was read. */
  copyReadAt?: string
}

/** `copyReadAt` for a result, only when its response was a kept copy. */
function copyStamp(response: Response): { copyReadAt?: string } {
  const at = copyReadAt(response)
  return at ? { copyReadAt: at } : {}
}

/**
 * Fetches sensitivity units intersecting a bounding box.
 *
 * Coverage is real but patchy: province-wide about 5,000 units carry an
 * established objective and about 6,400 a VAC rating, and around Prince George
 * VAC is set on only a handful. Callers have to treat both as missing rather
 * than assume a rating exists.
 */
export async function fetchSensitivityUnits(
  bounds: Bounds,
  options: InventoryQueryOptions & { signal?: AbortSignal } = {},
): Promise<InventoryQueryResult> {
  const url = buildInventoryQueryUrl(BC_VISUAL_LAYERS.sensitivityUnits, bounds, options)
  const response = await inventoryFetch(url, { signal: options.signal })
  if (!response.ok) {
    throw new Error(`BC inventory service returned ${response.status} ${response.statusText}`)
  }

  const payload = await response.json()
  // ArcGIS reports failures with a 200 and an error body.
  const failure = (payload as { error?: { message?: string } }).error
  if (failure) throw new Error(failure.message ?? 'The BC inventory service rejected the query')

  const units = parseSensitivityUnits(payload)
  const maxRecords = options.maxRecords ?? MAX_RECORDS
  return { units, truncated: units.length >= maxRecords, ...copyStamp(response) }
}

/** Counts worth showing after a lookup, since so much of the inventory is unrated. */
export function summariseUnits(units: BcSensitivityUnit[]): {
  total: number
  withObjective: number
  withVac: number
  scenicAreas: number
} {
  return {
    total: units.length,
    withObjective: units.filter((unit) => unit.objectiveId !== null).length,
    withVac: units.filter((unit) => unit.vac !== null).length,
    scenicAreas: units.filter((unit) => unit.scenicArea).length,
  }
}

export function unitsToGeoJson(units: BcSensitivityUnit[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: units.map((unit) => ({
      type: 'Feature',
      id: unit.id,
      geometry: unit.geometry,
      properties: {
        id: unit.id,
        name: unit.name,
        objectiveId: unit.objectiveId ?? '',
        vac: unit.vac ?? '',
        vsc: unit.vsc ?? '',
        scenicArea: unit.scenicArea ? 1 : 0,
        // Units with nothing established are drawn back, so the ones that
        // actually constrain harvesting stand out.
        rated: unit.objectiveId ? 1 : 0,
      },
    })),
  }
}

export type BcHarvestedArea = {
  openingId: string
  name: string
  /** Mid-year of harvest, which is what green-up is measured from. */
  harvestYear: number | null
  /** Share of the opening that was clearcut rather than partial cut. */
  clearcutPercent: number | null
  areaHectares: number | null
  geometry: PolygonGeometry
}

const HARVEST_FIELDS = [
  'OPENING_ID',
  'AREA_HA',
  'HARVEST_MID_YEAR_CALENDAR',
  'HARVEST_START_YEAR_CALENDAR',
  'PERCENT_CLEARCUT',
  'DATA_SOURCE',
].join(',')

/**
 * ArcGIS query URL for consolidated cutblocks over a bbox, on the current BCGW service (`BC_HARVEST_SERVICE`,
 * layer 543). The `whse` copy's layer 4 returned no cutblocks where the current one returns dozens.
 */
export function buildHarvestQueryUrl(
  bounds: Bounds,
  { simplifyDegrees = DEFAULT_SIMPLIFY_DEGREES, maxRecords = MAX_RECORDS }: InventoryQueryOptions = {},
): string {
  const parameters = new URLSearchParams({
    geometry: bounds.join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: HARVEST_FIELDS,
    returnGeometry: 'true',
    resultRecordCount: String(maxRecords),
    f: 'geojson',
  })
  if (simplifyDegrees > 0) parameters.set('maxAllowableOffset', String(simplifyDegrees))
  return `${BC_HARVEST_SERVICE}/query?${parameters.toString()}`
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function parseHarvestedAreas(payload: unknown): BcHarvestedArea[] {
  const collection = payload as { features?: unknown }
  if (!Array.isArray(collection?.features)) return []

  return collection.features.flatMap((entry, index): BcHarvestedArea[] => {
    const feature = entry as { geometry?: unknown; properties?: Record<string, unknown> }
    const geometry = feature.geometry as PolygonGeometry | undefined
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return []

    const properties = feature.properties ?? {}
    // Openings detected from imagery carry no opening id, so fall back to the
    // feature's position rather than dropping real disturbance on the ground.
    const openingId = String(properties.OPENING_ID ?? '').trim() || `cutblock-${index + 1}`
    const harvestYear =
      finiteNumber(properties.HARVEST_MID_YEAR_CALENDAR) ?? finiteNumber(properties.HARVEST_START_YEAR_CALENDAR)

    return [
      {
        openingId,
        name: harvestYear ? `Cutblock ${openingId} (${harvestYear})` : `Cutblock ${openingId}`,
        harvestYear,
        clearcutPercent: finiteNumber(properties.PERCENT_CLEARCUT),
        areaHectares: finiteNumber(properties.AREA_HA),
        geometry,
      },
    ]
  })
}

export type HarvestQueryResult = {
  areas: BcHarvestedArea[]
  truncated: boolean
  /** Set when the service could not be reached and this is a kept copy: when that copy was read. */
  copyReadAt?: string
}

/**
 * Fetches existing openings over a bbox. What counts as current alteration is
 * decided later, by green-up age and clearcut share — this returns everything
 * so the cut-off stays a visible setting rather than a hidden filter.
 */
export async function fetchHarvestedAreas(
  bounds: Bounds,
  options: InventoryQueryOptions & { signal?: AbortSignal } = {},
): Promise<HarvestQueryResult> {
  const response = await inventoryFetch(buildHarvestQueryUrl(bounds, options), { signal: options.signal })
  if (!response.ok) {
    throw new Error(`BC harvest service returned ${response.status} ${response.statusText}`)
  }

  const payload = await response.json()
  const failure = (payload as { error?: { message?: string } }).error
  if (failure) throw new Error(failure.message ?? 'The BC harvest service rejected the query')

  const areas = parseHarvestedAreas(payload)
  const maxRecords = options.maxRecords ?? MAX_RECORDS
  return { areas, truncated: areas.length >= maxRecords, ...copyStamp(response) }
}

/** ArcGIS query URL for the stand heights that screen a sightline. */
export function buildCanopyQueryUrl(
  bounds: Bounds,
  { simplifyDegrees = DEFAULT_SIMPLIFY_DEGREES, maxRecords = MAX_RECORDS }: InventoryQueryOptions = {},
): string {
  const parameters = new URLSearchParams({
    geometry: bounds.join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'I_SPECIES_HEIGHT_1,I_CROWN_CLOSURE_PERCENT,I_SPECIES_CODE_1,REFERENCE_YEAR',
    returnGeometry: 'true',
    resultRecordCount: String(maxRecords),
    f: 'geojson',
  })
  if (simplifyDegrees > 0) parameters.set('maxAllowableOffset', String(simplifyDegrees))
  return `${BC_VISUAL_SERVICE}/${BC_VISUAL_LAYERS.forestCover}/query?${parameters.toString()}`
}

export function parseCanopyStands(payload: unknown): CanopyStand[] {
  const collection = payload as { features?: unknown }
  if (!Array.isArray(collection?.features)) return []

  return collection.features.flatMap((entry): CanopyStand[] => {
    const feature = entry as { geometry?: unknown; properties?: Record<string, unknown> }
    const geometry = feature.geometry as PolygonGeometry | undefined
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') return []

    const properties = feature.properties ?? {}
    const heightMeters = finiteNumber(properties.I_SPECIES_HEIGHT_1)
    // A stand with no projected height screens nothing this page can defend.
    if (heightMeters === null || heightMeters <= 0) return []

    const speciesCode = typeof properties.I_SPECIES_CODE_1 === 'string' ? properties.I_SPECIES_CODE_1.trim() : ''

    return [
      {
        heightMeters,
        crownClosurePercent: finiteNumber(properties.I_CROWN_CLOSURE_PERCENT),
        // The leading species is already on the wire for this query; it is what
        // lets the drawn stand be the species actually recorded on the ground
        // rather than a regional guess.
        speciesCode: speciesCode || null,
        geometry,
      },
    ]
  })
}

/**
 * Fetches stand heights over a bbox, for screening.
 *
 * Coverage is partial by construction — this is silviculture forest cover, so
 * it describes managed openings and their regeneration rather than the whole
 * forest. It is enough to stop a fifteen-year-old block reading as bare ground,
 * and not enough to model a mature stand screening a view across a valley.
 */
export async function fetchCanopyStands(
  bounds: Bounds,
  options: InventoryQueryOptions & { signal?: AbortSignal } = {},
): Promise<{ stands: CanopyStand[]; truncated: boolean }> {
  const response = await inventoryFetch(buildCanopyQueryUrl(bounds, options), { signal: options.signal })
  if (!response.ok) {
    throw new Error(`BC vegetation inventory returned ${response.status} ${response.statusText}`)
  }

  const payload = await response.json()
  const failure = (payload as { error?: { message?: string } }).error
  if (failure) throw new Error(failure.message ?? 'The BC vegetation inventory rejected the query')

  const stands = parseCanopyStands(payload)
  const maxRecords = options.maxRecords ?? MAX_RECORDS
  return { stands, truncated: stands.length >= maxRecords, ...copyStamp(response) }
}
