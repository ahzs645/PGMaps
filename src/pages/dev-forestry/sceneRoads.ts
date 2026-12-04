/**
 * Roads the road view's drawn stand is kept off: the province's mapped roads round the scene, read once per box, and
 * roads the reviewer adds (a Forest Service Road the atlas lacks, a spur drawn on the plan, a tenure road section picked
 * from the read). Each is a running surface the road view draws on its ground and a cleared right-of-way no stem stands
 * in.
 *
 * Display only, like the tree-free areas: a road clearing changes the drawn timber and so the picture, never the run.
 * The scene's fields (`clearMappedRoads`, `addedRoads`) are deleted in `sceneFingerprint` and absent from
 * `AnalysisInput`. Not the road to assess (`scene.viewpoint`): that is the line the run stands its stations on.
 *
 * Mapped roads come from a fixed read keyed to the scene's box, never from the basemap's loaded tiles (the package an
 * engine is handed must not depend on what the plan had loaded, as with water, `sceneWater.ts`): BC's Digital Road
 * Atlas by DataBC's WFS, box in `CQL_FILTER` longitude first, `propertyName` narrow. Tenure road sections come from the
 * road designer's source (`BC_ROADS_SERVICE`, `src/lib/forestry/bcForestRoads.ts`), read only when the reviewer asks,
 * and are candidates: a tenure record says a road was authorised, never that it was built, so one becomes a road here
 * only by the reviewer's Add.
 *
 * Free of DOM and network access: `fetch` is passed in.
 */
import { readBoundedText } from '@/lib/boundedText'
import { BC_ROADS_SERVICE, tenureRoadClass } from '@/lib/forestry/bcForestRoads'

import { bufferLine } from './forest'
import { lineLengthMeters, type PolygonGeometry } from './visibility'

export type LngLat = [number, number]
export type Box = [west: number, south: number, east: number, north: number]

/**
 * The classes a road is drawn by. Widths are a screen, not a survey or a standard: the running surface and the
 * timber-free right-of-way a road of the class typically leaves in the BC Interior, in line with the widths the road
 * view already clears along the road to assess by its basemap class (trunk 40 m, secondary 30 m, track 12 m;
 * `ROAD_CLEARING_METERS`). A reviewer who knows a road's width sets it on the road.
 */
export const SCENE_ROAD_CLASSES = {
  highway: { label: 'Highway or arterial', surfaceMeters: 10, clearedMeters: 40 },
  local: { label: 'Local or collector road', surfaceMeters: 8, clearedMeters: 24 },
  fsr: { label: 'Forest Service Road or mainline', surfaceMeters: 6, clearedMeters: 20 },
  resource: { label: 'Resource road', surfaceMeters: 5, clearedMeters: 14 },
  spur: { label: 'Spur, driveway or service road', surfaceMeters: 4, clearedMeters: 10 },
} as const satisfies Record<string, { label: string; surfaceMeters: number; clearedMeters: number }>

export type SceneRoadClass = keyof typeof SCENE_ROAD_CLASSES
export const SCENE_ROAD_CLASS_IDS = Object.keys(SCENE_ROAD_CLASSES) as SceneRoadClass[]

export const MIN_CLEARED_WIDTH_METERS = 4
export const MAX_CLEARED_WIDTH_METERS = 120

/** A road on the scene: drawn by the reviewer, or taken from a read on their click. */
export type SceneRoad = {
  id: string
  name: string
  roadClass: SceneRoadClass
  /** One line, or the parts of a multi-part record. */
  lines: LngLat[][]
  /** The right-of-way's width, when the reviewer set one; else the class's. */
  clearedWidthMeters?: number
  /** Where it came from: drawn on the plan, or a tenure road section the read found (`sourceId` its object id). */
  source: 'drawn' | 'tenure'
  sourceId?: string
  /** Paved: drawn in asphalt's colour on the road view's ground. */
  paved?: boolean
}

export const MAX_ADDED_ROADS = 50
/** Vertices kept per line of an added road. */
export const MAX_ROAD_VERTICES = 5000

const isLngLat = (value: unknown): value is LngLat =>
  Array.isArray(value) &&
  value.length >= 2 &&
  typeof value[0] === 'number' &&
  typeof value[1] === 'number' &&
  Number.isFinite(value[0]) &&
  Number.isFinite(value[1]) &&
  Math.abs(value[0]) <= 180 &&
  Math.abs(value[1]) <= 85

function parseLine(value: unknown): LngLat[] | null {
  if (!Array.isArray(value)) return null
  const line = value
    .filter(isLngLat)
    .slice(0, MAX_ROAD_VERTICES)
    .map((point) => [point[0], point[1]] as LngLat)
  return line.length >= 2 ? line : null
}

/** For `flatMap`: a line in a list of one, or none. */
const lineOrNone = (value: unknown): LngLat[][] => {
  const line = parseLine(value)
  return line ? [line] : []
}

export function clampClearedWidth(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_CLEARED_WIDTH_METERS, Math.max(MIN_CLEARED_WIDTH_METERS, value))
    : undefined
}

/** Reads saved roads, dropping any that are not a line rather than failing the whole scene. */
export function parseAddedRoads(raw: unknown): SceneRoad[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const roads: SceneRoad[] = []
  for (const value of raw.slice(0, MAX_ADDED_ROADS)) {
    const road = value as Partial<SceneRoad> | null
    if (!road || typeof road.id !== 'string' || !road.id || seen.has(road.id)) continue
    const lines = Array.isArray(road.lines) ? road.lines.flatMap(lineOrNone) : []
    if (!lines.length) continue
    seen.add(road.id)
    const width = clampClearedWidth(road.clearedWidthMeters)
    roads.push({
      id: road.id,
      name: typeof road.name === 'string' && road.name.trim() ? road.name.slice(0, 200) : 'Added road',
      roadClass: SCENE_ROAD_CLASS_IDS.includes(road.roadClass as SceneRoadClass)
        ? (road.roadClass as SceneRoadClass)
        : 'fsr',
      lines,
      ...(width !== undefined ? { clearedWidthMeters: width } : {}),
      source: road.source === 'tenure' ? 'tenure' : 'drawn',
      ...(typeof road.sourceId === 'string' && road.sourceId ? { sourceId: road.sourceId.slice(0, 80) } : {}),
      ...(road.paved === true ? { paved: true } : {}),
    })
  }
  return roads
}

export const clearedWidthOf = (road: Pick<SceneRoad, 'roadClass' | 'clearedWidthMeters'>) =>
  road.clearedWidthMeters ?? SCENE_ROAD_CLASSES[road.roadClass].clearedMeters

/** The running surface, never wider than the right-of-way. */
export const surfaceWidthOf = (road: Pick<SceneRoad, 'roadClass' | 'clearedWidthMeters'>) =>
  Math.min(SCENE_ROAD_CLASSES[road.roadClass].surfaceMeters, clearedWidthOf(road))

// ─── Strips ──────────────────────────────────────────────────────────────────────────────────────────────

/** A run of a line is buffered whole up to this length; longer lines are cut into runs, so a run's box stays small. */
export const STRIP_RUN_METERS = 400
/** A vertex turning more than this ends a run: one strip round a hairpin folds back over itself. */
export const STRIP_RUN_TURN_DEGREES = 35

const METERS_PER_DEGREE_LAT = 111_320

/** A regular 12-gon of `radius` metres round `at`: the cap where two runs meet. */
function cap(at: LngLat, radius: number): GeoJSON.Polygon {
  const lat = radius / METERS_PER_DEGREE_LAT
  const lng = lat / Math.max(0.05, Math.cos((at[1] * Math.PI) / 180))
  const ring: LngLat[] = []
  for (let step = 0; step < 12; step++) {
    const angle = (step / 12) * Math.PI * 2
    ring.push([at[0] + Math.cos(angle) * lng, at[1] + Math.sin(angle) * lat])
  }
  ring.push([...ring[0]] as LngLat)
  return { type: 'Polygon', coordinates: [ring] }
}

function turnDegrees(a: LngLat, b: LngLat, c: LngLat): number {
  const scale = Math.cos((b[1] * Math.PI) / 180)
  const h1 = Math.atan2(b[1] - a[1], (b[0] - a[0]) * scale)
  const h2 = Math.atan2(c[1] - b[1], (c[0] - b[0]) * scale)
  let turn = Math.abs(h2 - h1)
  if (turn > Math.PI) turn = 2 * Math.PI - turn
  return (turn * 180) / Math.PI
}

/**
 * A line as strips `widthMeters` wide: runs of at most `STRIP_RUN_METERS`, cut where it turns sharply, each buffered
 * (`bufferLine`), and a round cap where two runs meet so no wedge of ground is left between them. Many small polygons
 * rather than one long one: each has its own box, so a stem tested against them (`preparePolygons`) reads only the
 * runs near it, and a road that changes regrows only the patches round its own runs (`harvestChangeBoxes`).
 */
export function lineStrips(line: ReadonlyArray<LngLat>, widthMeters: number): GeoJSON.Polygon[] {
  const points = line.filter(
    (point, index) => index === 0 || point[0] !== line[index - 1][0] || point[1] !== line[index - 1][1],
  )
  if (points.length < 2 || !(widthMeters > 0)) return []
  const half = widthMeters / 2
  const strips: GeoJSON.Polygon[] = []
  let start = 0
  let length = 0
  for (let index = 1; index < points.length; index++) {
    length += lineLengthMeters([points[index - 1], points[index]])
    const last = index === points.length - 1
    const sharp = !last && turnDegrees(points[index - 1], points[index], points[index + 1]) > STRIP_RUN_TURN_DEGREES
    if (!last && !sharp && length < STRIP_RUN_METERS) continue
    const strip = bufferLine(points.slice(start, index + 1), half)
    if (strip) strips.push(strip)
    if (!last) strips.push(cap(points[index], half))
    start = index
    length = 0
  }
  return strips
}

/** Every road's cleared right-of-way as strips: the ground no stem stands in. */
export function roadClearings(roads: ReadonlyArray<Pick<SceneRoad, 'lines' | 'roadClass' | 'clearedWidthMeters'>>) {
  const out: PolygonGeometry[] = []
  for (const road of roads) for (const line of road.lines) out.push(...lineStrips(line, clearedWidthOf(road)))
  return out
}

/** Every road's running surface as strips, `paved` on each, for the road view's ground. */
export function roadSurfaces(roads: ReadonlyArray<SceneRoad>): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const road of roads)
    for (const line of road.lines)
      for (const geometry of lineStrips(line, surfaceWidthOf(road)))
        features.push({ type: 'Feature', properties: { paved: road.paved ? 1 : 0 }, geometry })
  return { type: 'FeatureCollection', features }
}

/** Roads as lines for the plan, `kind` naming the legend row and `id` the road. */
export function roadLines(roads: ReadonlyArray<SceneRoad>, kind: string): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: roads.map((road) => ({
      type: 'Feature',
      id: road.id,
      properties: { id: road.id, name: road.name, kind, roadClass: road.roadClass },
      geometry:
        road.lines.length === 1
          ? { type: 'LineString', coordinates: road.lines[0] }
          : { type: 'MultiLineString', coordinates: road.lines },
    })),
  }
}

export const roadLengthMeters = (road: Pick<SceneRoad, 'lines'>) =>
  road.lines.reduce((sum, line) => sum + lineLengthMeters(line), 0)

// ─── Reads ───────────────────────────────────────────────────────────────────────────────────────────────

export const DRA_WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'
export const DRA_TYPE_NAME = 'WHSE_BASEMAPPING.DRA_DGTL_ROAD_ATLAS_MPAR_SP'
/** Most atlas lines one read returns; a fuller box is named as cut short and drawn as far as it was read. */
export const MAX_MAPPED_ROADS = 5000
/** Most bytes one atlas read may send (5,000 lines read about 5 MB). */
export const MAX_MAPPED_ROAD_BYTES = 16 * 1024 * 1024
/** The grid the box is rounded out to, degrees, as the water's: nearby scenes read the same box. */
export const SCENE_ROAD_GRID_DEGREES = 0.01

/** Surfaces and classes that leave no cleared road to draw: grown over, decommissioned, trails, skid trails, ferries. */
export const DRA_SKIPPED_SURFACES = ['overgrown', 'decommissioned'] as const
export const DRA_SKIPPED_CLASSES = ['trail', 'skid', 'ferry', 'proposed', 'water', 'runway'] as const

export function sceneRoadBox(bounds: Box): Box {
  const g = SCENE_ROAD_GRID_DEGREES
  const down = (v: number) => Number((Math.floor(v / g + 1e-9) * g).toFixed(6))
  const up = (v: number) => Number((Math.ceil(v / g - 1e-9) * g).toFixed(6))
  return [down(bounds[0]), down(bounds[1]), up(bounds[2]), up(bounds[3])]
}

const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(',')

export function mappedRoadsUrl(box: Box): string {
  const [w, s, e, n] = box
  return `${DRA_WFS}?${new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: DRA_TYPE_NAME,
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    count: String(MAX_MAPPED_ROADS),
    sortBy: 'DIGITAL_ROAD_ATLAS_LINE_ID',
    propertyName: 'DIGITAL_ROAD_ATLAS_LINE_ID,ROAD_CLASS,ROAD_SURFACE,GEOMETRY',
    // Longitude first: CQL's BBOX, unlike WFS 2.0's bbox parameter with EPSG:4326.
    CQL_FILTER:
      `BBOX(GEOMETRY,${w},${s},${e},${n},'EPSG:4326')` +
      ` AND ROAD_SURFACE NOT IN (${quoted(DRA_SKIPPED_SURFACES)})` +
      ` AND ROAD_CLASS NOT IN (${quoted(DRA_SKIPPED_CLASSES)})`,
  }).toString()}`
}

/** The class an atlas line is drawn as; null for one that leaves no cleared road (`DRA_SKIPPED_*`). */
export function atlasRoadClass(roadClass: unknown, surface: unknown): SceneRoadClass | null {
  if (typeof surface === 'string' && (DRA_SKIPPED_SURFACES as readonly string[]).includes(surface)) return null
  switch (roadClass) {
    case 'freeway':
    case 'expressway':
    case 'highway':
    case 'arterial':
    case 'ramp':
    case 'yield':
      return 'highway'
    case 'collector':
    case 'local':
    case 'strata':
    case 'lane':
      return 'local'
    case 'resource':
    case 'unclassified':
    case 'recreation':
    case 'restricted':
      return 'resource'
    case 'driveway':
    case 'service':
    case 'alleyway':
      return 'spur'
    default:
      return null
  }
}

function linesOf(geometry: GeoJSON.Geometry | null | undefined): LngLat[][] {
  if (!geometry) return []
  const raw =
    geometry.type === 'LineString'
      ? [geometry.coordinates]
      : geometry.type === 'MultiLineString'
        ? geometry.coordinates
        : []
  return raw.flatMap(lineOrNone)
}

export type MappedRoads =
  | { status: 'ready'; box: Box; roads: SceneRoad[]; truncated: boolean; readAt: string }
  | { status: 'error'; box: Box; error: string }

/** The atlas reply as roads: one per line id, ordered by it, so two reads of one box give the same roads in order. */
export function mappedRoadsFromReply(payload: unknown): { roads: SceneRoad[]; truncated: boolean } {
  const reply = payload as { features?: unknown; numberMatched?: unknown; exceptions?: unknown }
  if (reply?.exceptions) throw new Error('DataBC refused the road atlas query.')
  if (!Array.isArray(reply?.features)) throw new Error('DataBC sent no road atlas list.')
  const byId = new Map<string, SceneRoad>()
  reply.features.forEach((entry, index) => {
    const feature = entry as { id?: unknown; geometry?: GeoJSON.Geometry | null; properties?: Record<string, unknown> }
    const roadClass = atlasRoadClass(feature.properties?.ROAD_CLASS, feature.properties?.ROAD_SURFACE)
    const lines = linesOf(feature.geometry)
    if (!roadClass || !lines.length) return
    const id = String(feature.properties?.DIGITAL_ROAD_ATLAS_LINE_ID ?? feature.id ?? `#${index}`)
    if (byId.has(id)) return
    byId.set(id, {
      id: `dra-${id}`,
      name: SCENE_ROAD_CLASSES[roadClass].label,
      roadClass,
      lines,
      source: 'drawn',
      sourceId: id,
      ...(feature.properties?.ROAD_SURFACE === 'paved' ? { paved: true } : {}),
    })
  })
  const order = (id: string) => (Number.isFinite(Number(id)) ? Number(id) : Infinity)
  const roads = [...byId.entries()]
    .sort(([a], [b]) => order(a) - order(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([, road]) => road)
  const matched = typeof reply.numberMatched === 'number' ? reply.numberMatched : null
  const truncated = reply.features.length >= MAX_MAPPED_ROADS || (matched !== null && matched > reply.features.length)
  return { roads, truncated }
}

type ReadOptions = { signal?: AbortSignal; now?: () => string }

/** Reads the atlas for the box rounded to its grid; a failure is an answer that says so, never an empty network. */
export async function readMappedRoads(
  bounds: Box,
  fetcher: typeof fetch,
  { signal, now = () => new Date().toISOString() }: ReadOptions = {},
): Promise<MappedRoads> {
  const box = sceneRoadBox(bounds)
  try {
    const response = await fetcher(mappedRoadsUrl(box), { signal })
    if (!response.ok) throw new Error(`DataBC answered ${response.status} for the road atlas.`)
    const text = await readBoundedText(response, {
      maxBytes: MAX_MAPPED_ROAD_BYTES,
      tooLarge: 'The road atlas sent more than this page reads for one scene.',
      signal,
    })
    return { status: 'ready', box, ...mappedRoadsFromReply(JSON.parse(text)), readAt: now() }
  } catch (error) {
    if (signal?.aborted) throw error
    return { status: 'error', box, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Most tenure road sections one read lists (the service's own page size). */
export const MAX_TENURE_ROADS = 1000
export const MAX_TENURE_ROAD_BYTES = 10 * 1024 * 1024

/**
 * Forest Service Roads and road permits in the box, from the road designer's source. Names the road section and its
 * file only: no client field is asked for.
 */
export function tenureRoadsUrl(box: Box): string {
  return `${BC_ROADS_SERVICE}/query?${new URLSearchParams({
    f: 'geojson',
    where: "FILE_TYPE_CODE IN ('B40','B01')",
    geometry: box.join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    returnGeometry: 'true',
    resultRecordCount: String(MAX_TENURE_ROADS),
    orderByFields: 'OBJECTID',
    outFields: 'OBJECTID,ROAD_SECTION_NAME,ROAD_SECTION_ID,FOREST_FILE_ID,FILE_TYPE_CODE,LIFE_CYCLE_STATUS_CODE',
  }).toString()}`
}

/** A tenure road section the read found: a candidate the reviewer may add, never a road until they do. */
export type TenureRoad = SceneRoad & { status: string | null; kind: 'fsr' | 'permit' }

export type TenureRoads =
  | { status: 'ready'; box: Box; roads: TenureRoad[]; truncated: boolean; readAt: string }
  | { status: 'error'; box: Box; error: string }

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null)

export function tenureRoadsFromReply(payload: unknown): { roads: TenureRoad[]; truncated: boolean } {
  const reply = payload as {
    features?: unknown
    error?: { message?: string }
    exceededTransferLimit?: boolean
    properties?: { exceededTransferLimit?: boolean }
  }
  if (reply?.error) throw new Error(reply.error.message || 'The tenure road service could not answer.')
  if (!Array.isArray(reply?.features)) throw new Error('The tenure road service sent no list.')
  const roads: TenureRoad[] = []
  const seen = new Set<string>()
  reply.features.forEach((entry, index) => {
    const feature = entry as { id?: unknown; geometry?: GeoJSON.Geometry | null; properties?: Record<string, unknown> }
    const p = feature.properties ?? {}
    const kind = tenureRoadClass(p.FILE_TYPE_CODE)
    const lines = linesOf(feature.geometry)
    if (!kind || !lines.length) return
    const id = String(p.OBJECTID ?? feature.id ?? `#${index}`)
    if (seen.has(id)) return
    seen.add(id)
    const label = [text(p.ROAD_SECTION_NAME), text(p.FOREST_FILE_ID), text(p.ROAD_SECTION_ID)].filter(Boolean)
    roads.push({
      id: `tenure-${id}`,
      name: `${label.length ? label.join(' · ') : `Section ${id}`}${kind === 'fsr' ? ' (FSR)' : ''}`.slice(0, 200),
      roadClass: kind === 'fsr' ? 'fsr' : 'resource',
      lines,
      source: 'tenure',
      sourceId: id,
      status: text(p.LIFE_CYCLE_STATUS_CODE),
      kind,
    })
  })
  // Forest Service Roads first, then by length: the main lines a reviewer looks for lead the list.
  roads.sort((a, b) => (a.kind === b.kind ? roadLengthMeters(b) - roadLengthMeters(a) : a.kind === 'fsr' ? -1 : 1))
  const truncated =
    !!reply.exceededTransferLimit ||
    !!reply.properties?.exceededTransferLimit ||
    reply.features.length >= MAX_TENURE_ROADS
  return { roads, truncated }
}

export async function readTenureRoads(
  bounds: Box,
  fetcher: typeof fetch,
  { signal, now = () => new Date().toISOString() }: ReadOptions = {},
): Promise<TenureRoads> {
  const box = sceneRoadBox(bounds)
  try {
    const response = await fetcher(tenureRoadsUrl(box), { signal })
    if (!response.ok) throw new Error(`The tenure road service answered ${response.status}.`)
    const body = await readBoundedText(response, {
      maxBytes: MAX_TENURE_ROAD_BYTES,
      tooLarge: 'The tenure road service sent more than this page reads for one scene.',
      signal,
    })
    return { status: 'ready', box, ...tenureRoadsFromReply(JSON.parse(body)), readAt: now() }
  } catch (error) {
    if (signal?.aborted) throw error
    return { status: 'error', box, error: error instanceof Error ? error.message : String(error) }
  }
}

/** A tenure candidate as the road the reviewer adds: the same line, its own id, no candidate fields. */
export function roadFromTenure(candidate: TenureRoad, id: string): SceneRoad {
  return {
    id,
    name: candidate.name,
    roadClass: candidate.roadClass,
    lines: candidate.lines,
    source: 'tenure',
    ...(candidate.sourceId ? { sourceId: candidate.sourceId } : {}),
  }
}

/** What a package's notes say about the roads its stand was kept off, or null when none were. */
export function sceneRoadsNote(mapped: MappedRoads | null, enabled: boolean, added: number): string | null {
  const parts: string[] = []
  if (enabled) {
    if (!mapped) parts.push('mapped roads not yet read')
    else if (mapped.status === 'error') parts.push(`mapped roads not read (${mapped.error})`)
    else {
      const box = mapped.box.map((v) => v.toFixed(2)).join(', ')
      parts.push(
        `${mapped.roads.length} Digital Road Atlas lines in [${box}], read ${mapped.readAt.slice(0, 10)}${mapped.truncated ? ', cut short' : ''}`,
      )
    }
  }
  if (added) parts.push(`${added} road${added === 1 ? '' : 's'} the reviewer added`)
  return parts.length
    ? `Roads: the stand is kept off ${parts.join(' and ')}, at stated right-of-way widths (a display screen; no figure reads them).`
    : null
}
