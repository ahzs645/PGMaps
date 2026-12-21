import { readBoundedText } from '@/lib/boundedText'
import { DATABC_WFS, wfsRead } from '@/lib/forestry/wfsReads'
import {
  BC_STREAM_SOURCES,
  MAX_PROVINCIAL_STREAM_FEATURES,
  MAX_PROVINCIAL_VERTICES,
  parseProvincialStreamData,
  parseProvincialStreamSource,
  parseStreamQueryBounds,
  type ArcgisDataset,
  type FieldWidthDataset,
  type ProvincialDataset,
  type ProvincialFieldWidth,
  type ProvincialStreamData,
  type StreamQueryBounds,
} from './provincialStreamData'
import type { ProvincialProgress, StreamLoad } from './state/provincialStreams'
import type { ContextFeature, Coordinate } from './types'

export const STREAM_QUERY_PAGE_SIZE = 150
export const MAX_STREAM_RESPONSE_BYTES = 8 * 1024 * 1024
export const STREAM_QUERY_TIMEOUT_MS = 120_000
const datasets: ProvincialDataset[] = ['streams', 'fish', 'watersheds', 'pscis', 'fdis']
type SourceFeature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>

export function buildProvincialQuery(dataset: ArcgisDataset, bounds: StreamQueryBounds, ids?: string[]): string {
  parseStreamQueryBounds(bounds)
  const params = new URLSearchParams({ f: ids ? 'geojson' : 'json', where: '1=1' })
  if (ids) {
    if (!ids.length || ids.length > STREAM_QUERY_PAGE_SIZE || ids.some((id) => !/^\d{1,18}$/.test(id)))
      throw Error('Use a bounded page of source record IDs.')
    params.set('objectIds', ids.join(','))
    params.set('outFields', BC_STREAM_SOURCES[dataset].fields)
    params.set('outSR', '4326')
    params.set('returnGeometry', 'true')
    params.set('orderByFields', 'OBJECTID')
    params.set('resultRecordCount', String(STREAM_QUERY_PAGE_SIZE))
  } else {
    params.set('geometry', bounds.join(','))
    params.set('geometryType', 'esriGeometryEnvelope')
    params.set('inSR', '4326')
    params.set('spatialRel', 'esriSpatialRelIntersects')
    params.set('returnIdsOnly', 'true')
    params.set('returnGeometry', 'false')
  }
  return `${BC_STREAM_SOURCES[dataset].serviceUrl}/query?${params}`
}

function recordId(value: unknown): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value)
  if (typeof value === 'string' && /^\d{1,18}$/.test(value)) return value
  throw Error('The provincial service returned a missing or invalid record ID.')
}
function responseObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw Error('The provincial service returned invalid JSON.')
  const r = raw as Record<string, unknown>
  if (r.error) throw Error('The provincial service could not complete this query. Try again or import local data.')
  if (r.exceededTransferLimit || (r.properties as Record<string, unknown> | undefined)?.exceededTransferLimit)
    throw Error('The provincial service truncated this query. No partial evidence was loaded; use a smaller extent.')
  return r
}
function sourceIds(raw: unknown, dataset: ArcgisDataset): string[] {
  const r = responseObject(raw)
  // ArcGIS uses null for a successful empty ID inventory (observed on fish and watershed queries).
  if (r.objectIds === null && r.objectIdFieldName === 'OBJECTID') return []
  if (!Array.isArray(r.objectIds)) throw Error('The provincial service did not return an ID inventory.')
  if (r.objectIds.length > BC_STREAM_SOURCES[dataset].limit)
    throw Error(
      `Too many ${BC_STREAM_SOURCES[dataset].name} records. Use a shorter active road; no partial data was loaded.`,
    )
  const ids = r.objectIds.map(recordId).sort((a, b) => a.length - b.length || a.localeCompare(b))
  if (new Set(ids).size !== ids.length) throw Error('The provincial ID inventory contains duplicate records.')
  return ids
}
function sourcePage(raw: unknown, expected: string[]): SourceFeature[] {
  const r = responseObject(raw)
  if (r.type !== 'FeatureCollection' || !Array.isArray(r.features))
    throw Error('The provincial service did not return GeoJSON features.')
  const features = r.features as SourceFeature[]
  const ids = features.map((f) => {
    if (!f || f.type !== 'Feature' || !f.geometry || !f.properties) throw Error('A provincial feature is malformed.')
    return recordId(f.properties.OBJECTID)
  })
  if (ids.length !== expected.length || new Set(ids).size !== ids.length || ids.some((id) => !expected.includes(id)))
    throw Error('Provincial records changed or a page is incomplete. Retry the query; no partial data was loaded.')
  return features
}

async function readJson(url: string, signal: AbortSignal, fetcher: typeof fetch, budget: { bytes: number }) {
  const response = await fetcher(url, { signal })
  if (!response.ok) throw Error(`Provincial stream query failed (${response.status}). Try again or import local data.`)
  const text = await readBoundedText(response, {
    maxBytes: MAX_STREAM_RESPONSE_BYTES,
    tooLarge: 'Provincial stream response is too large. Use a smaller extent.',
    empty: 'The provincial service returned an empty response.',
    signal,
    budget,
  })
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw Error('The provincial service returned unreadable JSON.')
  }
}

async function loadArcgisDataset(
  dataset: ArcgisDataset,
  bounds: StreamQueryBounds,
  signal: AbortSignal,
  fetcher: typeof fetch,
) {
  const budget = { bytes: 0 }
  const url = buildProvincialQuery(dataset, bounds)
  const ids = sourceIds(await readJson(url, signal, fetcher, budget), dataset)
  const result: SourceFeature[] = []
  for (let offset = 0; offset < ids.length; offset += STREAM_QUERY_PAGE_SIZE) {
    const pageIds = ids.slice(offset, offset + STREAM_QUERY_PAGE_SIZE)
    result.push(
      ...sourcePage(await readJson(buildProvincialQuery(dataset, bounds, pageIds), signal, fetcher, budget), pageIds),
    )
  }
  const after = sourceIds(await readJson(url, signal, fetcher, budget), dataset)
  if (JSON.stringify(ids) !== JSON.stringify(after))
    throw Error('The provincial query changed during loading. Retry; no partial data was loaded.')
  return result
}

/**
 * PSCIS from DataBC's WFS view in one query sorted by OBJECTID: every record in the box, or an error
 * when there are more than the limit (asked for one more to tell). No partial evidence is returned.
 */
async function loadPscis(bounds: StreamQueryBounds, signal: AbortSignal, fetcher: typeof fetch) {
  const source = BC_STREAM_SOURCES.pscis
  const [w, s, e, n] = bounds
  const { features, truncated } = await wfsRead({
    fetch: fetcher,
    signal,
    layer: source.wfsLayer,
    filter: `BBOX(GEOMETRY,${w},${s},${e},${n},'EPSG:4326')`,
    propertyName: `${source.fields},GEOMETRY`,
    sortBy: 'OBJECTID',
    cap: source.limit + 1,
  })
  if (truncated || features.length > source.limit)
    throw Error(`Too many ${source.name} records. Use a shorter active road; no partial data was loaded.`)
  const result = features.map((f): SourceFeature => {
    if (!f || !f.geometry || !f.properties) throw Error('A provincial feature is malformed.')
    return { type: 'Feature', geometry: f.geometry, properties: f.properties }
  })
  const ids = result.map((f) => recordId(f.properties.OBJECTID))
  if (new Set(ids).size !== ids.length) throw Error('The provincial ID inventory contains duplicate records.')
  return result
}

function loadDataset(
  dataset: ProvincialDataset,
  bounds: StreamQueryBounds,
  signal: AbortSignal,
  fetcher: typeof fetch,
) {
  return dataset === 'pscis' ? loadPscis(bounds, signal, fetcher) : loadArcgisDataset(dataset, bounds, signal, fetcher)
}

/** A field width's source record: PSCIS by its crossing ID on the WFS view, FDIS by OBJECTID on ArcGIS. */
export function fieldWidthRecordUrl(width: Pick<ProvincialFieldWidth, 'dataset' | 'id' | 'recordId'>): string | null {
  if (width.dataset === 'pscis') {
    if (!width.recordId) return null
    const source = BC_STREAM_SOURCES.pscis
    return `${DATABC_WFS}?${new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: source.wfsLayer,
      outputFormat: 'json',
      srsName: 'EPSG:4326',
      propertyName: source.fields,
      CQL_FILTER: `STREAM_CROSSING_ID=${recordId(width.recordId)}`,
    })}`
  }
  return `${BC_STREAM_SOURCES.fdis.serviceUrl}/query?${new URLSearchParams({
    f: 'pjson',
    objectIds: width.id,
    outFields: BC_STREAM_SOURCES.fdis.fields,
    returnGeometry: 'false',
  })}`
}

const sourceText = (value: unknown, max = 300): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
const sourceNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
const optionalId = (value: unknown) => (value == null ? null : recordId(value))
/** ArcGIS dates come as epoch milliseconds, WFS dates as text (`2006-08-21Z`): the day, or null. */
function sourceDay(value: unknown): string | null {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?!\d)/.test(value)) return value.slice(0, 10)
  const date = typeof value === 'number' || typeof value === 'string' ? new Date(value) : null
  return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null
}
/** "Y"/"Yes" and "N"/"No"; anything else is not recorded. */
function sourceFlag(value: unknown): boolean | null {
  const v = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return v === 'Y' || v === 'YES' ? true : v === 'N' || v === 'NO' ? false : null
}
const sourceWidth = (value: unknown): number | null => {
  const n = sourceNumber(value)
  return n !== null && n > 0 && n <= 1000 ? n : null
}

function fieldWidthOf(dataset: FieldWidthDataset, f: SourceFeature): ProvincialFieldWidth {
  const p = f.properties
  if (f.geometry.type !== 'Point') throw Error('Measured channel widths must be point geometry.')
  const pscis = dataset === 'pscis'
  return {
    dataset,
    id: recordId(p.OBJECTID),
    recordId: optionalId(pscis ? p.STREAM_CROSSING_ID : p.STREAM_SAMPLE_SITE_ID),
    coordinate: f.geometry.coordinates as Coordinate,
    widthM: sourceWidth(pscis ? p.DOWNSTREAM_CHANNEL_WIDTH : p.CHANNEL_WIDTH),
    measuredOn: sourceDay(pscis ? p.ASSESSMENT_DATE : p.SURVEY_DATE),
    visibleChannel: pscis ? null : sourceFlag(p.VISIBLE_CHANNEL_IND),
    intermittent: pscis ? null : sourceFlag(p.INTERMITTENT_IND),
    gradientPercent: pscis ? null : sourceNumber(p.GRADIENT),
    fishObserved: pscis ? sourceFlag(p.FISH_OBSERVED_IND) : null,
    locationConfident: pscis ? sourceFlag(p.LOCATION_CONFIDENCE_IND) : null,
  }
}

export function normalizeProvincialContext(
  raw: Record<ProvincialDataset, SourceFeature[]>,
  bounds: StreamQueryBounds,
  retrievedAt: string,
): { streams: ContextFeature[]; data: ProvincialStreamData } {
  const streams: ContextFeature[] = []
  let vertices = 0
  for (const feature of raw.streams) {
    const p = feature.properties,
      sourceId = recordId(p.OBJECTID)
    const g = feature.geometry
    if (g.type !== 'LineString' && g.type !== 'MultiLineString') throw Error('FWA flow arcs must be line geometry.')
    const parts = g.type === 'LineString' ? [g.coordinates] : g.coordinates
    if (!parts.length) throw Error('FWA flow arc geometry is empty.')
    parts.forEach((part, index) => {
      vertices += part.length
      if (part.length < 2 || part.length > 10000 || vertices > MAX_PROVINCIAL_VERTICES)
        throw Error('Crop FWA linework to the project vertex limits. No partial data was loaded.')
      const coordinates = part.map((point): Coordinate => {
        if (
          point.length < 2 ||
          point.length > 3 ||
          !point.every(Number.isFinite) ||
          Math.abs(point[0]) > 180 ||
          Math.abs(point[1]) >= 85
        )
          throw Error('FWA flow arcs must use WGS84 longitude/latitude.')
        return [point[0], point[1]]
      })
      streams.push({
        id: `bc-fwa-${sourceId}-${index}`,
        name: sourceText(p.GNIS_NAME) ?? `FWA flow arc ${sourceId}`,
        kind: 'stream',
        geometry: { type: 'LineString', coordinates },
        streamSource: parseProvincialStreamSource({
          dataset: 'bc-fwa',
          sourceId,
          retrievedAt,
          queryBounds: bounds,
          edgeType: sourceNumber(p.EDGE_TYPE),
          blueLineKey: optionalId(p.BLUE_LINE_KEY),
          watershedCode: sourceText(p.FWA_WATERSHED_CODE),
          streamOrder: sourceNumber(p.STREAM_ORDER),
          featureCode: sourceText(p.FEATURE_CODE),
          featureSource: sourceText(p.FEATURE_SOURCE),
          // A measure locates a point only along a single line: a second part starts elsewhere.
          downstreamRouteMeasure: parts.length === 1 ? sourceNumber(p.DOWNSTREAM_ROUTE_MEASURE) : null,
          watershedGroup: sourceGroup(p.WATERSHED_GROUP_CODE),
        }),
      })
    })
  }
  if (streams.length > MAX_PROVINCIAL_STREAM_FEATURES) throw Error('Too many FWA stream parts. Use a smaller extent.')
  const fish = raw.fish.map((f) => {
    const p = f.properties
    if (f.geometry.type !== 'Point') throw Error('Fish observations must be point geometry.')
    const d = p.OBSERVATION_DATE
    const parsedDate = typeof d === 'number' || typeof d === 'string' ? new Date(d) : null
    const url = sourceText(p.ACAT_REPORT_URL, 2000)
    return {
      id: recordId(p.OBJECTID),
      observationId: optionalId(p.FISH_OBSERVATION_POINT_ID),
      coordinate: f.geometry.coordinates,
      species: sourceText(p.SPECIES_NAME) ?? sourceText(p.SPECIES_CODE) ?? 'Species not recorded',
      observedOn: parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate.toISOString() : null,
      waterbody: sourceText(p.GAZETTED_NAME),
      reportUrl: url && /^https:\/\//i.test(url) ? url : null,
    }
  })
  const watersheds = raw.watersheds.map((f) => ({
    id: recordId(f.properties.OBJECTID),
    sourceId: optionalId(f.properties.WLS_CW_SYSID),
    name: sourceText(f.properties.CW_NAME) ?? 'Unnamed community watershed',
    code: sourceText(f.properties.CW_CODE),
    legislation: sourceText(f.properties.CW_LEGISLATION),
    status: sourceText(f.properties.CW_STATUS),
    geometry: f.geometry,
  }))
  const data = parseProvincialStreamData({
    schema: 'bc-stream-context-v1',
    bounds,
    retrievedAt,
    coverage: 'complete-query',
    sourceCounts: Object.fromEntries(datasets.map((key) => [key, raw[key].length])),
    streamFeatureIds: streams.map((f) => f.id),
    fish,
    watersheds,
    fieldWidths: [...raw.pscis.map((f) => fieldWidthOf('pscis', f)), ...raw.fdis.map((f) => fieldWidthOf('fdis', f))],
  })
  return { streams, data }
}

/**
 * Start the five inventories together. The checked stream inventory anchors the query. Publish
 * only whole, normalized sources, with no count for any source that has not passed its checks.
 * Retrying a partial query asks for only its missing sources, over the identical bounds.
 */
export async function loadProvincialSources(
  { bounds, resume, publish }: StreamLoad,
  signal: AbortSignal,
  report: (status: ProvincialProgress) => void,
  fetcher: typeof fetch = fetch,
) {
  parseStreamQueryBounds(bounds)
  signal.throwIfAborted()
  if (resume && (resume.coverage !== 'partial-query' || resume.bounds.some((v, i) => v !== bounds[i])))
    throw Error('Retry requires the same incomplete stream query.')
  const pending = new Set(datasets.filter((d) => resume?.sourceCounts[d] === undefined))
  const failures: ProvincialProgress['failures'] = {}
  const progress = () => report({ pending: [...pending], failures: { ...failures } })
  const controller = new AbortController()
  const stop = () => controller.abort(signal.reason)
  signal.addEventListener('abort', stop, { once: true })
  const retrievedAt = resume?.retrievedAt ?? new Date().toISOString()
  const counts = { ...resume?.sourceCounts }
  let fish = resume?.fish ?? []
  let watersheds = resume?.watersheds ?? []
  let widths = resume?.fieldWidths ?? []
  let ids = resume?.streamFeatureIds
  const read = async (dataset: ProvincialDataset) => {
    const timer = new AbortController()
    const cancel = () => timer.abort(controller.signal.reason)
    controller.signal.addEventListener('abort', cancel, { once: true })
    const timeout = setTimeout(
      () => timer.abort(Error('The source timed out. Retry the query.')),
      STREAM_QUERY_TIMEOUT_MS,
    )
    try {
      const features = await loadDataset(dataset, bounds, timer.signal, fetcher)
      timer.signal.throwIfAborted()
      const part = normalizeProvincialContext(
        { streams: [], fish: [], watersheds: [], pscis: [], fdis: [], [dataset]: features },
        bounds,
        retrievedAt,
      )
      if (dataset === 'streams') ids = part.data.streamFeatureIds
      if (dataset === 'fish') fish = part.data.fish
      if (dataset === 'watersheds') watersheds = part.data.watersheds
      if (dataset === 'pscis' || dataset === 'fdis') widths = [...widths, ...(part.data.fieldWidths ?? [])]
      counts[dataset] = features.length
      if (ids) {
        const data = parseProvincialStreamData({
          schema: 'bc-stream-context-v1',
          bounds,
          retrievedAt,
          coverage: datasets.every((d) => counts[d] !== undefined) ? 'complete-query' : 'partial-query',
          sourceCounts: counts,
          streamFeatureIds: ids,
          fish,
          watersheds,
          ...(counts.pscis !== undefined || counts.fdis !== undefined ? { fieldWidths: widths } : {}),
        })
        publish(data, dataset === 'streams' ? part.streams : undefined)
      }
    } catch (cause) {
      if (controller.signal.aborted) return
      const error = timer.signal.reason ?? cause
      failures[dataset] = error instanceof Error ? error.message : 'Source unavailable.'
      if (dataset === 'streams') controller.abort()
    } finally {
      clearTimeout(timeout)
      controller.signal.removeEventListener('abort', cancel)
      pending.delete(dataset)
      if (!signal.aborted) progress()
    }
  }
  try {
    progress()
    await Promise.all([...pending].map(read))
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

// For callers that need a complete snapshot, use exactly the same inventory and timeout checks.
export async function loadBcStreamContext(
  bounds: StreamQueryBounds,
  signal = new AbortController().signal,
  fetcher: typeof fetch = fetch,
) {
  let streams: ContextFeature[] = []
  let data: ProvincialStreamData | undefined
  let failure: string | undefined
  await loadProvincialSources(
    {
      bounds,
      publish: (next, lines) => {
        if (lines) streams = lines
        data = next
      },
    },
    signal,
    ({ failures }) => {
      failure = failures.streams ?? Object.values(failures)[0]
    },
    fetcher,
  )
  if (!data || data.coverage !== 'complete-query') throw Error(failure ?? 'Stream evidence incomplete.')
  return { streams, data }
}

function sourceGroup(value: unknown): string | null {
  const text = sourceText(value)
  return text && /^[A-Z]{4}$/.test(text) ? text : null
}
