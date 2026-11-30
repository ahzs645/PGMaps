/**
 * The water a scene is drawn and packaged with, read from sources a server can read again: FWA lakes, rivers and
 * man-made waterbodies and the TRIM ocean, from DataBC's WFS, over a box rounded out to a fixed grid.
 *
 * The road view used to take its water from whatever basemap vector tiles the plan map had loaded
 * (`basemapContext.ts`): a lake's pieces depended on the map's zoom and which tiles had arrived, so the same view
 * could be packaged for an engine with different water, and nothing off the page could build it again. Here the
 * answer depends only on the box: each polygon is clipped to it, kept once by its source and id, and ordered by them,
 * so two reads of the same box give the same polygons in the same order whatever order DataBC sent them in.
 *
 * As everywhere on the page, the box goes in `CQL_FILTER` longitude first, never the WFS `bbox` parameter, and
 * `propertyName` stays narrow. `fetch` is passed in (the page passes `inventoryFetch`); no DOM or network access.
 */
import type { PolygonGeometry } from './visibility'

export const SCENE_WATER_WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'

/** Most features a source's read returns; a fuller source is named as cut short. */
export const MAX_SCENE_WATER_FEATURES = 5000

/** The grid the box is rounded out to, degrees: nearby scenes read the same box, and a read's address is stable. */
export const SCENE_WATER_GRID_DEGREES = 0.01

export type SceneWaterSource = { id: 'lakes' | 'rivers' | 'manmade' | 'ocean'; typeName: string; idField: string }

/** In the order the water is kept and listed. */
export const SCENE_WATER_SOURCES: readonly SceneWaterSource[] = [
  { id: 'lakes', typeName: 'WHSE_BASEMAPPING.FWA_LAKES_POLY', idField: 'WATERBODY_POLY_ID' },
  { id: 'rivers', typeName: 'WHSE_BASEMAPPING.FWA_RIVERS_POLY', idField: 'WATERBODY_POLY_ID' },
  { id: 'manmade', typeName: 'WHSE_BASEMAPPING.FWA_MANMADE_WATERBODIES_POLY', idField: 'WATERBODY_POLY_ID' },
  // The sea: FWA has no ocean polygons. TRIM's are whole coastlines, so they are clipped to the box here.
  { id: 'ocean', typeName: 'WHSE_BASEMAPPING.TRIM_EBM_OCEAN', idField: 'OBJECTID' },
]

export type Box = [west: number, south: number, east: number, north: number]

/** The box rounded outward to `SCENE_WATER_GRID_DEGREES`. */
export function sceneWaterBox(bounds: Box): Box {
  const g = SCENE_WATER_GRID_DEGREES
  const down = (v: number) => Number((Math.floor(v / g + 1e-9) * g).toFixed(6))
  const up = (v: number) => Number((Math.ceil(v / g - 1e-9) * g).toFixed(6))
  return [down(bounds[0]), down(bounds[1]), up(bounds[2]), up(bounds[3])]
}

export function sceneWaterUrl(source: SceneWaterSource, box: Box): string {
  const [w, s, e, n] = box
  return `${SCENE_WATER_WFS}?${new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: source.typeName,
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    count: String(MAX_SCENE_WATER_FEATURES),
    propertyName: `${source.idField},GEOMETRY`,
    // Longitude first: CQL's BBOX, unlike WFS 2.0's bbox parameter with EPSG:4326.
    CQL_FILTER: `BBOX(GEOMETRY,${w},${s},${e},${n},'EPSG:4326')`,
  }).toString()}`
}

type Ring = GeoJSON.Position[]

/**
 * A ring clipped to the box (Sutherland–Hodgman against its four edges). A ring that wraps the box may come back with
 * edges along the box's border; for drawing and point-in-polygon tests that is the same water. Null when nothing of
 * the ring is left.
 */
export function clipRingToBox(ring: readonly GeoJSON.Position[], box: Box): Ring | null {
  let points: Ring = ring.slice(0, ring.length > 1 && samePoint(ring[0], ring[ring.length - 1]) ? -1 : undefined)
  const edges: Array<
    [inside: (p: GeoJSON.Position) => boolean, cut: (a: GeoJSON.Position, b: GeoJSON.Position) => GeoJSON.Position]
  > = [
    [(p) => p[0] >= box[0], (a, b) => atX(a, b, box[0])],
    [(p) => p[0] <= box[2], (a, b) => atX(a, b, box[2])],
    [(p) => p[1] >= box[1], (a, b) => atY(a, b, box[1])],
    [(p) => p[1] <= box[3], (a, b) => atY(a, b, box[3])],
  ]
  for (const [inside, cut] of edges) {
    if (!points.length) return null
    const out: Ring = []
    for (let i = 0; i < points.length; i++) {
      const current = points[i],
        previous = points[(i + points.length - 1) % points.length]
      const now = inside(current),
        before = inside(previous)
      if (now) {
        if (!before) out.push(cut(previous, current))
        out.push(current)
      } else if (before) out.push(cut(previous, current))
    }
    points = out
  }
  if (points.length < 3) return null
  return [...points, points[0]]
}

const samePoint = (a: GeoJSON.Position, b: GeoJSON.Position) => a[0] === b[0] && a[1] === b[1]
const atX = (a: GeoJSON.Position, b: GeoJSON.Position, x: number): GeoJSON.Position => [
  x,
  a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]),
]
const atY = (a: GeoJSON.Position, b: GeoJSON.Position, y: number): GeoJSON.Position => [
  a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]),
  y,
]

/** A polygon or multipolygon clipped to the box; null when none of it is inside. */
export function clipPolygonToBox(geometry: PolygonGeometry, box: Box): PolygonGeometry | null {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const kept = polygons.flatMap((rings) => {
    const outer = rings[0] ? clipRingToBox(rings[0], box) : null
    if (!outer) return []
    const holes = rings.slice(1).flatMap((hole) => {
      const clipped = clipRingToBox(hole, box)
      return clipped ? [clipped] : []
    })
    return [[outer, ...holes]]
  })
  if (!kept.length) return null
  return kept.length === 1 ? { type: 'Polygon', coordinates: kept[0] } : { type: 'MultiPolygon', coordinates: kept }
}

export type SceneWaterRead = { source: SceneWaterSource; payload: unknown }

/**
 * The water from each source's reply: polygons clipped to the box, each source's features kept once by id and ordered
 * by it, the sources in `SCENE_WATER_SOURCES` order. `truncated` names the sources that hit the feature cap.
 */
export function sceneWaterFromReads(reads: readonly SceneWaterRead[], box: Box) {
  const water: PolygonGeometry[] = []
  const truncated: string[] = []
  const ordered = [...reads].sort(
    (a, b) => SCENE_WATER_SOURCES.indexOf(a.source) - SCENE_WATER_SOURCES.indexOf(b.source),
  )
  for (const { source, payload } of ordered) {
    const reply = payload as { features?: unknown; numberMatched?: unknown }
    if (!Array.isArray(reply?.features)) throw new Error(`DataBC sent no ${source.id} list.`)
    const byId = new Map<string, PolygonGeometry>()
    reply.features.forEach((entry, index) => {
      const feature = entry as {
        id?: unknown
        geometry?: GeoJSON.Geometry | null
        properties?: Record<string, unknown>
      }
      const geometry = feature.geometry
      if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return
      const raw = feature.properties?.[source.idField] ?? feature.id ?? `#${index}`
      const id = String(raw)
      if (!byId.has(id)) byId.set(id, geometry)
    })
    const ids = [...byId.keys()].sort((a, b) => {
      const x = Number(a),
        y = Number(b)
      return Number.isFinite(x) && Number.isFinite(y) ? x - y : a < b ? -1 : a > b ? 1 : 0
    })
    for (const id of ids) {
      const clipped = clipPolygonToBox(byId.get(id)!, box)
      if (clipped) water.push(clipped)
    }
    const matched = typeof reply.numberMatched === 'number' ? reply.numberMatched : null
    if (reply.features.length >= MAX_SCENE_WATER_FEATURES || (matched !== null && matched > reply.features.length))
      truncated.push(source.id)
  }
  return { water, truncated }
}

export type SceneWater =
  | { status: 'ready'; box: Box; water: PolygonGeometry[]; truncated: string[]; readAt: string }
  | { status: 'error'; box: Box; error: string }

/** Reads every source for the box; one that fails fails the whole read, which the page names and falls back from. */
export async function readSceneWater(
  bounds: Box,
  fetcher: typeof fetch,
  { signal, now = () => new Date().toISOString() }: { signal?: AbortSignal; now?: () => string } = {},
): Promise<SceneWater> {
  const box = sceneWaterBox(bounds)
  try {
    const reads = await Promise.all(
      SCENE_WATER_SOURCES.map(async (source) => {
        const response = await fetcher(sceneWaterUrl(source, box), { signal })
        if (!response.ok) throw new Error(`DataBC answered ${response.status} for ${source.id}.`)
        const payload: unknown = await response.json()
        if ((payload as { exceptions?: unknown })?.exceptions) throw new Error(`DataBC refused the ${source.id} query.`)
        return { source, payload }
      }),
    )
    return { status: 'ready', box, ...sceneWaterFromReads(reads, box), readAt: now() }
  } catch (error) {
    if (signal?.aborted) throw error
    return { status: 'error', box, error: error instanceof Error ? error.message : String(error) }
  }
}

/** What a package's notes say its water came from. */
export function sceneWaterNote(read: SceneWater | null): string {
  if (!read) return 'Water: the basemap tiles the plan map had loaded (the water read had not answered yet).'
  if (read.status === 'error')
    return `Water: the basemap tiles the plan map had loaded (the FWA and TRIM read failed: ${read.error}).`
  const box = read.box.map((v) => v.toFixed(2)).join(', ')
  const cut = read.truncated.length ? `; cut short: ${read.truncated.join(', ')}` : ''
  return `Water: FWA lakes, rivers and man-made waterbodies and TRIM ocean in [${box}], read ${read.readAt.slice(0, 10)}${cut}.`
}
