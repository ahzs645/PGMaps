/**
 * BC's Digital Road Atlas read as a network a log truck can be followed over: every mapped road round
 * a block, and the highways and named roads out to the mills. The atlas breaks each road where another
 * meets it, so two roads join where their ends share a point. A mapped road is not proof that it can be
 * driven, or that anyone may haul on it. DOM- and network-free: `fetch` is passed in.
 */
import type { Position } from 'geojson'
import { tenureRoadClass } from './bcForestRoads'
import { wfsRead, type Fetch } from './wfsReads'

export type Box = [west: number, south: number, east: number, north: number]
export type RoadKind = 'highway' | 'public' | 'fsr' | 'resource' | 'ferry'

export interface AtlasRoad {
  id: number
  name?: string
  kind: RoadKind
  /** As the atlas prints it: paved, loose, rough, overgrown. */
  surface: string
  line: Position[]
}

const LAYER = 'pub:WHSE_BASEMAPPING.DRA_DGTL_ROAD_ATLAS_MPAR_SP'
/** The ramps count: without them two highways that meet at an interchange never join. */
const MAIN = ['freeway', 'highway', 'arterial', 'collector', 'ramp', 'yield', 'ferry']
/** Not ways out for a loaded truck. */
const NOT_HAUL = [
  'trail',
  'skid',
  'driveway',
  'water',
  'pedestrian',
  'lane',
  'recreation',
  'runway',
  'strata',
  'restricted',
  'alleyway',
  'service',
  'proposed',
]
/** The atlas marks a road nobody has kept open. */
export const isGrownIn = (road: Pick<AtlasRoad, 'surface'>) =>
  road.surface === 'overgrown' || road.surface === 'rehabilitated' || road.surface === 'decommissioned'

const quoted = (values: string[]) => values.map((v) => `'${v}'`).join(',')

function kindOf(roadClass: string, name: string | undefined): RoadKind {
  if (roadClass === 'ferry') return 'ferry'
  if (['freeway', 'highway', 'arterial'].includes(roadClass)) return 'highway'
  if (name && /\bFSR\b|forest service/i.test(name)) return 'fsr'
  return ['resource', 'unclassified'].includes(roadClass) ? 'resource' : 'public'
}

/** The atlas prints “unsigned” where a road has no name of its own. */
const named = (name: string) => (/^unsigned$/i.test(name.trim()) ? undefined : name.trim() || undefined)

async function read(box: Box, extra: string, cap: number, fetch: Fetch, signal?: AbortSignal) {
  const { features, truncated } = await wfsRead({
    fetch,
    signal,
    layer: LAYER,
    filter: `BBOX(GEOMETRY,${box.map((n) => n.toFixed(4)).join(',')},'EPSG:4326') AND ${extra}`,
    propertyName: 'GEOMETRY,DIGITAL_ROAD_ATLAS_LINE_ID,ROAD_NAME_FULL,ROAD_CLASS,ROAD_SURFACE',
    sortBy: 'OBJECTID',
    cap,
    pageSize: 10_000,
  })
  if (truncated) throw Error('There are more roads here than can be read at once.')
  return features.flatMap(({ geometry, properties: p }): AtlasRoad[] => {
    if (geometry?.type !== 'LineString' || geometry.coordinates.length < 2) return []
    const name = typeof p.ROAD_NAME_FULL === 'string' ? named(p.ROAD_NAME_FULL) : undefined
    const kind = kindOf(String(p.ROAD_CLASS), name)
    return [
      {
        id: Number(p.DIGITAL_ROAD_ATLAS_LINE_ID),
        ...(name ? { name } : {}),
        kind,
        surface: String(p.ROAD_SURFACE ?? 'unknown'),
        line: geometry.coordinates.map((c) => [c[0], c[1]]),
      },
    ]
  })
}

/** Every road in a small box. */
export const readRoadsNear = (box: Box, fetch: Fetch, signal?: AbortSignal) =>
  read(box, `ROAD_CLASS NOT IN (${quoted(NOT_HAUL)})`, 30_000, fetch, signal)

/** The highways, every named resource road and the gravel local roads that often join the two, over the country between a block and the mills. */
export const readHaulRoads = (box: Box, fetch: Fetch, signal?: AbortSignal) =>
  read(
    box,
    `(ROAD_CLASS IN (${quoted(MAIN)}) OR (ROAD_NAME_FULL IS NOT NULL AND (ROAD_CLASS = 'resource' OR (ROAD_CLASS = 'local' AND ROAD_SURFACE <> 'paved'))))`,
    60_000,
    fetch,
    signal,
  )

/** The paved local roads round a mill, which the wider read leaves out: often the last stretch to its gate. */
export const readMillRoads = (box: Box, fetch: Fetch, signal?: AbortSignal) =>
  read(box, "ROAD_CLASS = 'local' AND ROAD_SURFACE = 'paved' AND ROAD_NAME_FULL IS NOT NULL", 30_000, fetch, signal)

/** Mapped streams, rivers and lakes in a small box, each as the lines to test a crossing against. */
export async function readWaterLines(box: Box, fetch: Fetch, signal?: AbortSignal) {
  const filter = `BBOX(GEOMETRY,${box.map((n) => n.toFixed(5)).join(',')},'EPSG:4326')`
  const get = (layer: string, propertyName: string, sortBy: string) =>
    wfsRead({ fetch, signal, layer: 'pub:WHSE_BASEMAPPING.' + layer, filter, propertyName, sortBy, cap: 5000 })
  const [streams, rivers, lakes] = await Promise.all([
    get('FWA_STREAM_NETWORKS_SP', 'GEOMETRY,GNIS_NAME,EDGE_TYPE', 'LINEAR_FEATURE_ID'),
    get('FWA_RIVERS_POLY', 'GEOMETRY,GNIS_NAME_1', 'WATERBODY_POLY_ID'),
    get('FWA_LAKES_POLY', 'GEOMETRY,GNIS_NAME_1', 'WATERBODY_POLY_ID'),
  ])
  if (streams.truncated || rivers.truncated || lakes.truncated)
    throw Error('There is more water here than can be read.')
  const shores = (rows: typeof rivers, kind: string) =>
    rows.features.flatMap(({ geometry, properties: p }) => {
      const name = typeof p.GNIS_NAME_1 === 'string' && p.GNIS_NAME_1.trim() ? p.GNIS_NAME_1.trim() : kind
      const polygons =
        geometry?.type === 'Polygon'
          ? [geometry.coordinates]
          : geometry?.type === 'MultiPolygon'
            ? geometry.coordinates
            : []
      return polygons.map((rings) => ({ name, line: rings[0] }))
    })
  return {
    // Edge types under 1100 are flowing streams. The rest are the lines the atlas runs through lakes and wide rivers.
    streams: streams.features.flatMap(({ geometry, properties: p }) =>
      Number(p.EDGE_TYPE) < 1100
        ? geometry?.type === 'LineString'
          ? [geometry.coordinates]
          : geometry?.type === 'MultiLineString'
            ? geometry.coordinates
            : []
        : [],
    ),
    water: [...shores(rivers, 'an unnamed river'), ...shores(lakes, 'an unnamed lake')],
  }
}

/** The forest tenure record of the road at a point: whose road it is to haul on. No holder's name is asked for. */
export async function readRoadTenure(at: [number, number], fetch: Fetch, signal?: AbortSignal) {
  const [dx, dy] = [0.0008, 0.0005]
  const { features } = await wfsRead({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_TENURE.FTEN_ROAD_SECTION_LINES_SVW',
    filter: `BBOX(GEOMETRY,${[at[0] - dx, at[1] - dy, at[0] + dx, at[1] + dy].map((n) => n.toFixed(5)).join(',')},'EPSG:4326')`,
    propertyName: 'FOREST_FILE_ID,FILE_TYPE_CODE,LIFE_CYCLE_STATUS_CODE',
    sortBy: 'OBJECTID',
    cap: 50,
  })
  const found = features.flatMap(({ properties: p }) => {
    const kind = tenureRoadClass(p.FILE_TYPE_CODE)
    return kind && typeof p.FOREST_FILE_ID === 'string'
      ? [{ kind, file: p.FOREST_FILE_ID.trim(), active: p.LIFE_CYCLE_STATUS_CODE === 'ACTIVE' }]
      : []
  })
  // A record in force first, then a forest service road before a permit.
  return found.sort((a, b) => Number(b.active) - Number(a.active) || a.kind.localeCompare(b.kind))[0]
}

/** Classes that are not a road built on the ground. */
const NOT_GROUND = ['trail', 'water', 'ferry', 'pedestrian', 'runway', 'proposed']
/** Every road built in a box, whoever may use it and whether or not it is still open, to measure a watershed by. */
export const readBuiltRoads = (box: Box, fetch: Fetch, signal?: AbortSignal) =>
  read(box, `ROAD_CLASS NOT IN (${quoted(NOT_GROUND)})`, 60_000, fetch, signal)

/** Every tenure road that was authorized, open or retired. One still waiting for approval is left out. */
export async function readTenureRoads(box: Box, fetch: Fetch, signal?: AbortSignal): Promise<Position[][]> {
  const { features, truncated } = await wfsRead({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_TENURE.FTEN_ROAD_SEGMENT_LINES_SVW',
    filter: `BBOX(GEOMETRY,${box.map((n) => n.toFixed(4)).join(',')},'EPSG:4326') AND LIFE_CYCLE_STATUS_CODE <> 'PENDING'`,
    propertyName: 'GEOMETRY',
    sortBy: 'OBJECTID',
    cap: 40_000,
    pageSize: 10_000,
  })
  if (truncated) throw Error('There are more tenure roads here than can be read at once.')
  return features.flatMap(({ geometry }) => linesOf(geometry))
}

/** Flowing streams, and the lines the atlas runs through wide rivers: not the ones through lakes or underground. */
const STREAM_EDGES = [1000, 1050, 1100, 1150, 1250, 2000, 2300]
/** Every mapped stream in a box, each piece with the key of the stream it belongs to. */
export async function readStreams(box: Box, fetch: Fetch, signal?: AbortSignal) {
  const { features, truncated } = await wfsRead({
    fetch,
    signal,
    layer: 'pub:WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP',
    filter: `BBOX(GEOMETRY,${box.map((n) => n.toFixed(4)).join(',')},'EPSG:4326') AND EDGE_TYPE IN (${STREAM_EDGES.join(',')})`,
    propertyName: 'GEOMETRY,BLUE_LINE_KEY',
    sortBy: 'LINEAR_FEATURE_ID',
    cap: 80_000,
    pageSize: 10_000,
  })
  if (truncated) throw Error('There are more streams here than can be read at once.')
  return features.flatMap(({ geometry, properties: p }) =>
    linesOf(geometry).map((line) => ({ key: Number(p.BLUE_LINE_KEY), line })),
  )
}
const linesOf = (geometry: GeoJSON.Geometry | null): Position[][] =>
  geometry?.type === 'LineString'
    ? [geometry.coordinates]
    : geometry?.type === 'MultiLineString'
      ? geometry.coordinates
      : []
