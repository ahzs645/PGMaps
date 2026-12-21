/**
 * Reads what the Freshwater Atlas and the structure records say at one crossing (`fwaCrossing.ts`,
 * `crossingStructure.ts`): the watershed above it and the stream's gradient upstream from fwapg's
 * functions on the public FWA API, and the recorded structures within 15 m: Ministry of
 * Transportation structures, PSCIS assessments and railway bridges (DataBC WFS) and Digital
 * Road Atlas roads (the bcfishpass API's copy of the road atlas). Every part says why it is missing
 * when it is; none waits for another but the watershed and gradient, which need the point's measure.
 * A few kilobytes a crossing, but the watershed's outline (up to ~0.5 MB for a large basin).
 */
import { readBoundedText } from '@/lib/boundedText'
import { wfsRead } from '@/lib/forestry/wfsReads'
import {
  suggestCrossingStructure,
  DOUBLE_LINE_EDGE_TYPES,
  RECORDED_STRUCTURE_NEAR_M,
  type CrossingWaterbody,
  type NearbyStructure,
  type StructureSuggestion,
} from './crossingStructure'
import { distanceToLineM } from './fieldWidths'
import { BCFISHPASS_API, FWA_API, fwaApiUrl } from './fwaApi'
import {
  GRADIENT_INTERVAL_M,
  GRADIENT_READ_M,
  parseGradient,
  parseIndexPoint,
  parseWatershed,
  type FwaGradient,
  type FwaIndexedPoint,
  type FwaWatershed,
} from './fwaCrossing'
import {
  MAX_CROSSINGS_FILE_BYTES,
  nearestRecordedCrossing,
  parseCrossingsGroup,
  type CrossingsGroup,
  type RecordedCrossing,
} from './fishPassageCrossings'
import { withTimeout } from './requestTimeout'
import type { Coordinate } from './types'

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export const CROSSING_READ_TIMEOUT_MS = 25_000
export const MAX_SMALL_RESPONSE_BYTES = 256 * 1024
export const MAX_WATERSHED_RESPONSE_BYTES = 4 * 1024 * 1024
/** How far from the point `fwa_indexpoint` looks for the stream, m. */
export const INDEX_TOLERANCE_M = 100

export const MOT_STRUCTURES_LAYER = 'pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP'
export const PSCIS_ASSESSMENTS_LAYER = 'pub:WHSE_FISH.PSCIS_ASSESSMENT_SVW'
export const RAIL_STRUCTURES_LAYER = 'pub:WHSE_BASEMAPPING.GBA_RAILWAY_STRUCTURE_LINES_SP'
export const FWA_STREAMS_LAYER = 'pub:WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP'
/** The FWA's waterbody polygons, by the kind the structure rule names them. */
export const WATERBODY_LAYERS: readonly [CrossingWaterbody['kind'], string][] = [
  ['lake', 'pub:WHSE_BASEMAPPING.FWA_LAKES_POLY'],
  ['wetland', 'pub:WHSE_BASEMAPPING.FWA_WETLANDS_POLY'],
  ['man-made waterbody', 'pub:WHSE_BASEMAPPING.FWA_MANMADE_WATERBODIES_POLY'],
  ['river', 'pub:WHSE_BASEMAPPING.FWA_RIVERS_POLY'],
]
export const ROAD_ATLAS_COLLECTION = 'collections/whse_basemapping.transport_line'

export interface CrossingContextRequest {
  point: Coordinate
  /** The stream's blue line, when it is a provincial stream. */
  blueLineKey: number | null
  /** The point's route measure from the stream's own source, m; null asks `fwa_indexpoint`. */
  measureM: number | null
  streamOrder: number | null
  edgeType: number | null
  /** The crossings snapshot's file for the stream's watershed group, when it has one. */
  crossingsUrl?: string | null
}

export interface CrossingContextResult {
  /** The point on the FWA network the watershed and gradient were read at. */
  indexed: FwaIndexedPoint | null
  indexError: string | null
  watershed: FwaWatershed | null
  /**
   * The measure the watershed was read at: the point's, or `MOUTH_MEASURE_M` when fwapg returned none
   * at the point (seen on first-order streams near Prince George: 16 of 44). From the mouth it is the
   * whole stream's watershed, so at most the area above the point.
   */
  watershedMeasureM: number | null
  watershedError: string | null
  gradient: FwaGradient | null
  gradientError: string | null
  /**
   * The waterbody the stream's line runs through at the crossing, read only when its edge type is one
   * of `DOUBLE_LINE_EDGE_TYPES` (to leave out the rule for ponds); null otherwise or when it has none.
   */
  waterbody: CrossingWaterbody | null
  waterbodyError: string | null
  nearby: NearbyStructure[]
  /** The structure sources that did not answer, each with why. */
  structureErrors: string[]
  suggestion: StructureSuggestion
  /** bcfishpass's recorded crossing nearest the point on the same stream, from the snapshot. */
  recorded: (RecordedCrossing & { distanceM: number }) | null
  /** Why the snapshot was not read, when it was asked and failed; null when read or not asked. */
  recordedError: string | null
  /** Whether the snapshot was read (it is asked only for a provincial stream with a group). */
  recordedRead: boolean
}

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback

async function readJson(
  fetcher: Fetcher,
  url: string,
  signal: AbortSignal | undefined,
  what: string,
  maxBytes = MAX_SMALL_RESPONSE_BYTES,
): Promise<unknown> {
  const text = await withTimeout(
    async (s) => {
      const response = await fetcher(url, { signal: s })
      if (!response.ok) throw Error(`${what} answered ${response.status}.`)
      return readBoundedText(response, { maxBytes, tooLarge: `${what} sent more than expected.`, signal: s })
    },
    signal,
    CROSSING_READ_TIMEOUT_MS,
    `${what} did not answer in ${CROSSING_READ_TIMEOUT_MS / 1000} s.`,
  )
  return JSON.parse(text)
}

/** A box `m` metres round a point, as [west, south, east, north]. */
export function boxAround([lon, lat]: Coordinate, m: number): [number, number, number, number] {
  const dLat = m / 110_574,
    dLon = m / (111_320 * Math.cos((lat * Math.PI) / 180))
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat]
}

function lines(geometry: unknown): Coordinate[][] {
  const g = geometry as { type?: string; coordinates?: unknown } | null
  if (g?.type === 'Point') return [[g.coordinates as Coordinate]]
  if (g?.type === 'LineString' || g?.type === 'MultiPoint') return [g.coordinates as Coordinate[]]
  if (g?.type === 'MultiLineString' || g?.type === 'Polygon') return g.coordinates as Coordinate[][]
  return []
}

const distanceTo = (point: Coordinate, geometry: unknown) =>
  Math.min(Infinity, ...lines(geometry).map((l) => distanceToLineM(point, l)))

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Where the point falls on the FWA network: the request's own measure, or `fwa_indexpoint`'s. */
export async function indexPoint(
  request: CrossingContextRequest,
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<FwaIndexedPoint | null> {
  if (request.blueLineKey != null && request.measureM != null)
    return { blueLineKey: request.blueLineKey, measureM: request.measureM, distanceM: 0 }
  const [x, y] = request.point
  const body = await readJson(
    fetcher,
    fwaApiUrl(FWA_API, 'functions/postgisftw.fwa_indexpoint', {
      x: x.toFixed(7),
      y: y.toFixed(7),
      srid: '4326',
      tolerance: String(INDEX_TOLERANCE_M),
      num_features: '5',
    }),
    signal,
    'The FWA API',
  )
  return parseIndexPoint(body, request.blueLineKey)
}

/** Where the whole stream's watershed is read when fwapg cannot cut one at the point: a metre above its mouth. */
export const MOUTH_MEASURE_M = 1

/** The URL of the watershed above a measure on a blue line. */
export const watershedUrl = (blueLineKey: number, measureM: number) =>
  fwaApiUrl(FWA_API, 'functions/postgisftw.fwa_watershedatmeasure', {
    blue_line_key: String(blueLineKey),
    downstream_route_measure: measureM.toFixed(1),
  })

export async function readWatershed(at: FwaIndexedPoint, fetcher: Fetcher, signal?: AbortSignal) {
  const body = await readJson(
    fetcher,
    watershedUrl(at.blueLineKey, at.measureM),
    signal,
    'The FWA watershed',
    MAX_WATERSHED_RESPONSE_BYTES,
  )
  return parseWatershed(body)
}

export async function readGradient(at: FwaIndexedPoint, fetcher: Fetcher, signal?: AbortSignal) {
  const body = await readJson(
    fetcher,
    fwaApiUrl(FWA_API, 'functions/postgisftw.fwa_slopealonginterval', {
      blue_line_key: String(at.blueLineKey),
      interval_length: String(GRADIENT_INTERVAL_M),
      distance: String(GRADIENT_READ_M),
      // A whole number: given a decimal, the function answers an empty list.
      start_measure: String(Math.round(at.measureM)),
    }),
    signal,
    'The FWA gradient',
  )
  return parseGradient(body)
}

/** Road atlas roads within reach that carry a structure code. */
export async function readRoadAtlasStructures(point: Coordinate, fetcher: Fetcher, signal?: AbortSignal) {
  const body = (await readJson(
    fetcher,
    fwaApiUrl(BCFISHPASS_API, ROAD_ATLAS_COLLECTION, {
      bbox: boxAround(point, RECORDED_STRUCTURE_NEAR_M + 5)
        .map((v) => v.toFixed(7))
        .join(','),
      properties: 'transport_line_id,transport_line_structure_code',
      limit: '100',
    }),
    signal,
    'The road atlas',
  )) as { features?: { geometry?: unknown; properties?: Record<string, unknown> }[] }
  if (!Array.isArray(body.features)) throw Error('The road atlas returned no feature list.')
  return body.features.flatMap((f): NearbyStructure[] => {
    const code = text(f.properties?.transport_line_structure_code)
    if (!code) return []
    const distanceM = distanceTo(point, f.geometry)
    if (!(distanceM <= RECORDED_STRUCTURE_NEAR_M)) return []
    return [{ source: 'road-atlas', code, status: null, distanceM, id: String(f.properties?.transport_line_id ?? '') }]
  })
}

/** DataBC WFS records of a layer in a box round the point, by POST (`wfsRead`). */
async function wfsNear(
  point: Coordinate,
  layer: string,
  filter: string | null,
  propertyName: string,
  fetcher: Fetcher,
  signal?: AbortSignal,
  geometryColumn = 'GEOMETRY',
) {
  const [w, s, e, n] = boxAround(point, RECORDED_STRUCTURE_NEAR_M + 5).map((v) => v.toFixed(7))
  const bbox = `BBOX(${geometryColumn},${w},${s},${e},${n},'EPSG:4326')`
  const { features } = await withTimeout(
    (sig) =>
      wfsRead({
        fetch: fetcher,
        signal: sig,
        layer,
        filter: filter ? `${filter} AND ${bbox}` : bbox,
        propertyName,
        sortBy: 'OBJECTID',
        cap: 50,
      }),
    signal,
    CROSSING_READ_TIMEOUT_MS,
    `DataBC did not answer in ${CROSSING_READ_TIMEOUT_MS / 1000} s.`,
  )
  return features
}

/** Ministry of Transportation bridges and culverts within reach. */
export async function readMotStructures(point: Coordinate, fetcher: Fetcher, signal?: AbortSignal) {
  const features = await wfsNear(
    point,
    MOT_STRUCTURES_LAYER,
    "BMIS_STRUCTURE_TYPE IN ('BRIDGE','CULVERT')",
    'OBJECTID,BMIS_STRUCTURE_TYPE,BMIS_STRUCT_STATUS_TYPE_DESC,GEOMETRY',
    fetcher,
    signal,
  )
  return features.flatMap((f): NearbyStructure[] => {
    const code = text(f.properties.BMIS_STRUCTURE_TYPE)
    const distanceM = distanceTo(point, f.geometry)
    if (!code || !(distanceM <= RECORDED_STRUCTURE_NEAR_M)) return []
    return [
      {
        source: 'mot',
        code,
        status: text(f.properties.BMIS_STRUCT_STATUS_TYPE_DESC),
        distanceM,
        id: String(f.properties.OBJECTID ?? ''),
      },
    ]
  })
}

/**
 * PSCIS assessments within reach: their crossing type and subtype only. From DataBC's WFS view, which
 * holds every assessment (19,905 on 2026-12-17); DataBC's ArcGIS layer of them served 10,000.
 */
export async function readPscisStructures(point: Coordinate, fetcher: Fetcher, signal?: AbortSignal) {
  const features = await wfsNear(
    point,
    PSCIS_ASSESSMENTS_LAYER,
    null,
    'OBJECTID,STREAM_CROSSING_ID,CURRENT_CROSSING_TYPE_CODE,CURRENT_CROSSING_SUBTYPE_CODE,GEOMETRY',
    fetcher,
    signal,
  )
  return features.flatMap((f): NearbyStructure[] => {
    const code = text(f.properties.CURRENT_CROSSING_TYPE_CODE)
    const distanceM = distanceTo(point, f.geometry)
    if (!code || !(distanceM <= RECORDED_STRUCTURE_NEAR_M)) return []
    return [
      {
        source: 'pscis',
        code,
        subtype: text(f.properties.CURRENT_CROSSING_SUBTYPE_CODE),
        status: null,
        distanceM,
        id: String(f.properties.STREAM_CROSSING_ID ?? ''),
      },
    ]
  })
}

/** Railway bridges within reach, from the federal railway network's structure lines (OGL-Canada). */
export async function readRailStructures(point: Coordinate, fetcher: Fetcher, signal?: AbortSignal) {
  const features = await wfsNear(
    point,
    RAIL_STRUCTURES_LAYER,
    "STRUCTURE_TYPE = 'Bridge'",
    'OBJECTID,STRUCTURE_TYPE,SHAPE',
    fetcher,
    signal,
    'SHAPE',
  )
  return features.flatMap((f): NearbyStructure[] => {
    const code = text(f.properties.STRUCTURE_TYPE)
    const distanceM = distanceTo(point, f.geometry)
    if (!code || !(distanceM <= RECORDED_STRUCTURE_NEAR_M)) return []
    return [{ source: 'rail', code, status: null, distanceM, id: String(f.properties.OBJECTID ?? '') }]
  })
}

const STRUCTURE_SOURCES = [
  ['Road atlas', readRoadAtlasStructures],
  ['Ministry of Transportation structures', readMotStructures],
  ['PSCIS', readPscisStructures],
  ['Railway structures', readRailStructures],
] as const

const crossingGroups = new Map<string, Promise<CrossingsGroup>>()

/** A group file of the crossings snapshot, read once a session (a failed read is tried again next time). */
export function readCrossingsGroup(url: string, fetcher: Fetcher, signal?: AbortSignal): Promise<CrossingsGroup> {
  let group = crossingGroups.get(url)
  if (!group) {
    group = withTimeout(
      async (s) => {
        const response = await fetcher(url, { signal: s })
        if (response.status === 404) throw Error('The crossings snapshot has no file for this watershed group.')
        if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html'))
          throw Error(`The crossings snapshot answered ${response.status}.`)
        const text = await readBoundedText(response, {
          maxBytes: MAX_CROSSINGS_FILE_BYTES,
          tooLarge: 'The crossings snapshot sent more than one watershed group.',
          signal: s,
        })
        return parseCrossingsGroup(JSON.parse(text))
      },
      signal,
      CROSSING_READ_TIMEOUT_MS,
      `The crossings snapshot did not answer in ${CROSSING_READ_TIMEOUT_MS / 1000} s.`,
    )
    crossingGroups.set(url, group)
    group.catch(() => crossingGroups.delete(url))
  }
  return group
}

/**
 * The FWA waterbody a blue line runs through at a measure, from DataBC's WFS with no geometry: the
 * stream segment's `WATERBODY_KEY`, then that key's lake, wetland, man-made or river polygons' area.
 * Null when the segment has no waterbody.
 */
export async function readWaterbody(
  at: FwaIndexedPoint,
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<CrossingWaterbody | null> {
  const read = (layer: string, filter: string, propertyName: string) =>
    withTimeout(
      (s) => wfsRead({ fetch: fetcher, signal: s, layer, filter, propertyName, sortBy: 'OBJECTID', cap: 50 }),
      signal,
      CROSSING_READ_TIMEOUT_MS,
      `DataBC did not answer in ${CROSSING_READ_TIMEOUT_MS / 1000} s.`,
    )
  const m = at.measureM.toFixed(2)
  const segments = await read(
    FWA_STREAMS_LAYER,
    `BLUE_LINE_KEY=${Math.trunc(at.blueLineKey)} AND DOWNSTREAM_ROUTE_MEASURE<=${m} AND DOWNSTREAM_ROUTE_MEASURE+LENGTH_METRE>=${m}`,
    'WATERBODY_KEY',
  )
  const key = segments.features.map((f) => Number(f.properties.WATERBODY_KEY)).find((k) => k > 0)
  if (!key) return null
  const polygons = await Promise.all(
    WATERBODY_LAYERS.map(([, layer]) => read(layer, `WATERBODY_KEY=${key}`, 'AREA_HA')),
  )
  const i = polygons.findIndex((p) => p.features.length > 0)
  if (i < 0) return null
  const areaHa = polygons[i].features.reduce((sum, f) => sum + (Number(f.properties.AREA_HA) || 0), 0)
  return { key, kind: WATERBODY_LAYERS[i][0], areaHa }
}

/** Everything at one crossing, each part saying why it is missing when it is. */
export async function readCrossingContext(
  request: CrossingContextRequest,
  fetcher: Fetcher = fetch,
  signal?: AbortSignal,
): Promise<CrossingContextResult> {
  const fwa = (async () => {
    const out = {
      indexed: null as FwaIndexedPoint | null,
      indexError: null as string | null,
      watershed: null as FwaWatershed | null,
      watershedMeasureM: null as number | null,
      watershedError: null as string | null,
      gradient: null as FwaGradient | null,
      gradientError: null as string | null,
      waterbody: null as CrossingWaterbody | null,
      waterbodyError: null as string | null,
    }
    try {
      out.indexed = await indexPoint(request, fetcher, signal)
      if (!out.indexed) out.indexError = `No FWA stream within ${INDEX_TOLERANCE_M} m of the point.`
    } catch (error) {
      signal?.throwIfAborted()
      out.indexError = message(error, 'The FWA API did not answer.')
    }
    if (!out.indexed) return out
    const throughWater = request.edgeType !== null && DOUBLE_LINE_EDGE_TYPES.includes(request.edgeType)
    const [watershed, gradient, waterbody] = await Promise.allSettled([
      readWatershed(out.indexed, fetcher, signal),
      readGradient(out.indexed, fetcher, signal),
      throughWater ? readWaterbody(out.indexed, fetcher, signal) : null,
    ])
    if (waterbody.status === 'fulfilled') out.waterbody = waterbody.value
    else out.waterbodyError = message(waterbody.reason, 'The FWA waterbody could not be read.')
    if (watershed.status === 'fulfilled' && watershed.value) {
      out.watershed = watershed.value
      out.watershedMeasureM = out.indexed.measureM
    } else if (watershed.status === 'rejected')
      out.watershedError = message(watershed.reason, 'The FWA watershed could not be read.')
    else if (out.indexed.measureM > MOUTH_MEASURE_M) {
      try {
        const mouth = { ...out.indexed, measureM: MOUTH_MEASURE_M }
        out.watershed = await readWatershed(mouth, fetcher, signal)
        if (out.watershed) out.watershedMeasureM = MOUTH_MEASURE_M
      } catch (error) {
        signal?.throwIfAborted()
        out.watershedError = `fwapg cut no watershed at the crossing, and its read at the stream’s mouth failed: ${message(error, 'no answer')}`
      }
    }
    if (!out.watershed && !out.watershedError) out.watershedError = 'The FWA API found no watershed above this point.'
    if (gradient.status === 'fulfilled') out.gradient = gradient.value
    else out.gradientError = message(gradient.reason, 'The FWA gradient could not be read.')
    return out
  })()
  const structures = Promise.allSettled(STRUCTURE_SOURCES.map(([, read]) => read(request.point, fetcher, signal)))
  const recorded = request.crossingsUrl ? readCrossingsGroup(request.crossingsUrl, fetcher, signal) : null
  const [context, settled, group] = await Promise.all([
    fwa,
    structures,
    recorded?.then(
      (g) => ({ group: g, error: null }),
      (error: unknown) => ({ group: null, error: message(error, 'The crossings snapshot could not be read.') }),
    ),
  ])
  signal?.throwIfAborted()
  const nearby: NearbyStructure[] = []
  const structureErrors: string[] = []
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') nearby.push(...r.value)
    else structureErrors.push(`${STRUCTURE_SOURCES[i][0]}: ${message(r.reason, 'did not answer.')}`)
  })
  nearby.sort((a, b) => a.distanceM - b.distanceM)
  return {
    ...context,
    nearby,
    structureErrors,
    suggestion: suggestCrossingStructure({
      streamOrder: request.streamOrder,
      edgeType: request.edgeType,
      nearby,
      waterbody: context.waterbody,
    }),
    recorded:
      group?.group && (context.indexed?.blueLineKey ?? request.blueLineKey) != null
        ? nearestRecordedCrossing(group.group, (context.indexed?.blueLineKey ?? request.blueLineKey)!, request.point)
        : null,
    recordedError: group?.error ?? null,
    recordedRead: !!group?.group,
  }
}
