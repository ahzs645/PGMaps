/**
 * DataBC WFS reads shared by the tools that follow a shape's own polygons: the block planner's live
 * reads (old forest, mapped grazing evidence, *On this ground*) and the visual quality page's land
 * status checks, through the ground catalogue's reader (`src/lib/legal/groundLayerRead.ts`). Pages
 * of GeoJSON by POST, and reads that follow a shape's own polygons (`INTERSECTS` with each part's
 * outer ring), never its bounding box. Records are kept once by their id across parts.
 *
 * DOM- and network-free: `fetch` is passed in. Geometry comes back as WGS84 longitude, latitude.
 */
type GeoJsonGeometry = GeoJSON.Geometry
type MultiPolygon = GeoJSON.MultiPolygon
type Polygon = GeoJSON.Polygon
type Position = GeoJSON.Position

/** DataBC's public WFS, read by POST here and by GET elsewhere. */
export const DATABC_WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'

/** A footprint: one polygon or several, WGS84. */
export type Shape = Polygon | MultiPolygon

export type Fetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

export interface RawFeature {
  id?: string | number
  geometry: GeoJsonGeometry | null
  properties: Record<string, unknown>
}

export const PAGE_SIZE = 1000

export interface WfsQuery {
  fetch: Fetch
  signal?: AbortSignal
  layer: string
  filter: string
  propertyName?: string
  /** Keeps pages apart. Empty leaves it out: for a layer DataBC sorts very slowly, read in one page. */
  sortBy: string
  cap: number
  /** Only the whole answer is of use: a layer holding more than `cap` is refused after its first page. */
  whole?: boolean
  /** Records asked for at a time, up to DataBC's own limit of 10,000. For wide reads of small records. */
  pageSize?: number
  onPage?: (count: number) => void
}

/** Every page of a query, up to `cap` records; `truncated` when DataBC holds more. */
export async function wfsRead({
  fetch,
  signal,
  layer,
  filter,
  propertyName,
  sortBy,
  cap,
  whole,
  pageSize = PAGE_SIZE,
  onPage,
}: WfsQuery): Promise<{ features: RawFeature[]; truncated: boolean }> {
  const all: RawFeature[] = []
  for (let page = 0; ; page++) {
    const body = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: layer,
      outputFormat: 'json',
      srsName: 'EPSG:4326',
      CQL_FILTER: filter,
      ...(sortBy ? { sortBy } : {}),
      count: String(pageSize),
      // DataBC refuses a start position without a sort.
      ...(sortBy ? { startIndex: String(page * pageSize) } : {}),
      ...(propertyName ? { propertyName } : {}),
    })
    const response = await fetch(DATABC_WFS, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal,
    })
    if (!response.ok) throw Error(`DataBC answered ${response.status} for ${layer.replace(/^pub:/, '')}.`)
    const json = (await response.json()) as { features?: RawFeature[]; numberMatched?: number }
    if (!Array.isArray(json.features)) throw Error(`DataBC returned no feature collection for ${layer}.`)
    all.push(...json.features)
    onPage?.(all.length)
    if (whole && Number(json.numberMatched) > cap) return { features: all, truncated: true }
    if (!sortBy && json.features.length >= pageSize) return { features: all, truncated: true }
    if (all.length > cap) return { features: all.slice(0, cap), truncated: true }
    if (json.features.length < pageSize) return { features: all, truncated: false }
  }
}

/** Every page of a query; more than `cap` records stops the read with an error. */
export async function wfsPages(query: WfsQuery): Promise<RawFeature[]> {
  const { features, truncated } = await wfsRead(query)
  if (truncated) throw Error(`More than ${query.cap.toLocaleString()} records; the read stopped.`)
  return features
}

export const quote = (s: string) => `'${s.replace(/'/g, "''")}'`

export const shapeParts = (shape: Shape): Position[][][] =>
  shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates

const ringWkt = (ring: Position[]) => `((${ring.map(([x, y]) => `${x.toFixed(5)} ${y.toFixed(5)}`).join(',')}))`

/** One outer ring as CQL WKT, rounded to about a metre. Holes are left out: the clip later is exact. */
export function ringFilter(geometryField: string, ring: Position[]) {
  return `INTERSECTS(${geometryField},SRID=4326;POLYGON${ringWkt(ring)})`
}

/**
 * Several outer rings asked as one: a ring alone is `ringFilter`'s POLYGON, several a MULTIPOLYGON
 * (one spatial test). Asking the same as an OR of INTERSECTS was no faster and timed DataBC out (504).
 * The rings must not overlap, or the MULTIPOLYGON is not valid: `partGroups` keeps their boxes apart.
 */
export function ringsFilter(geometryField: string, rings: Position[][]) {
  if (rings.length === 1) return ringFilter(geometryField, rings[0])
  return `INTERSECTS(${geometryField},SRID=4326;MULTIPOLYGON(${rings.map(ringWkt).join(',')}))`
}

/**
 * How a footprint's parts are put together into reads (`partGroups`). Per part (`PER_PART`) is how
 * every reader asked before 28 November 2026, and what a grouped read falls back to.
 */
export interface PartGrouping {
  /** Most parts one read asks for. */
  maxParts: number
  /** Most ring vertices one read sends. A part with more than this is read on its own. */
  maxVertices: number
}

export const PER_PART: PartGrouping = { maxParts: 1, maxVertices: Infinity }

/**
 * A read of the parts together sends at most this many vertices: DataBC answered a MULTIPOLYGON of
 * 5,470 vertices (a 110 kB filter) in 3 s on 28 November 2026, the same records as part by part.
 */
export const MAX_READ_VERTICES = 5000

export const TOGETHER: PartGrouping = { maxParts: Infinity, maxVertices: MAX_READ_VERTICES }

type Box = [number, number, number, number]
/** A ring as the filter prints it, in units of 1e-5 degree: whole numbers, so every test below is exact. */
const printed = (ring: Position[]) => ring.map(([x, y]) => [Math.round(x * 1e5), Math.round(y * 1e5)] as const)
type Printed = ReturnType<typeof printed>
const boxOf = (ring: Printed): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of ring) {
    b[0] = Math.min(b[0], x)
    b[1] = Math.min(b[1], y)
    b[2] = Math.max(b[2], x)
    b[3] = Math.max(b[3], y)
  }
  return b
}
const boxesApart = (a: Box, b: Box) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]
const orient = (a: readonly number[], b: readonly number[], c: readonly number[]) =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
const onSegment = (a: readonly number[], b: readonly number[], p: readonly number[]) =>
  Math.min(a[0], b[0]) <= p[0] &&
  p[0] <= Math.max(a[0], b[0]) &&
  Math.min(a[1], b[1]) <= p[1] &&
  p[1] <= Math.max(a[1], b[1])
/** Whether two segments share any point, touching included. */
function segmentsMeet(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]) {
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  if (o1 !== o2 && o3 !== o4) return true
  return (
    (o1 === 0 && onSegment(a, b, c)) ||
    (o2 === 0 && onSegment(a, b, d)) ||
    (o3 === 0 && onSegment(c, d, a)) ||
    (o4 === 0 && onSegment(c, d, b))
  )
}
/** Whether a point lies inside a ring (even-odd); a point on the ring is caught by `segmentsMeet` first. */
function inside(p: readonly number[], ring: Printed) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}
/**
 * Whether two rings, as printed, share no point: no edges meeting or touching, and neither inside
 * the other. Rings apart make a valid MULTIPOLYGON.
 */
function ringsApart(a: { ring: Printed; box: Box }, b: { ring: Printed; box: Box }) {
  if (boxesApart(a.box, b.box)) return true
  for (let i = 1; i < a.ring.length; i++) {
    const p = a.ring[i - 1]
    const q = a.ring[i]
    const segment: Box = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]
    if (boxesApart(segment, b.box)) continue
    for (let j = 1; j < b.ring.length; j++) if (segmentsMeet(p, q, b.ring[j - 1], b.ring[j])) return false
  }
  return !inside(a.ring[0], b.ring) && !inside(b.ring[0], a.ring)
}

/**
 * The rings a shape is read by (each part's outer ring, or its convex hull with `byHull`), put
 * together into reads: in part order, each ring joins the first group whose rings are all apart from
 * its own as the filter prints them (no edge meeting or touching, neither inside the other) and that
 * stays within `grouping`'s limits, else starts a group. So a group is a valid MULTIPOLYGON: parts
 * that touch once rounded, and hulls of interlocking parts, which can overlap, are read apart.
 * Asking a group is asking each of its rings: the same records.
 */
export function partGroups(shape: Shape, byHull = false, grouping: PartGrouping = PER_PART): Position[][][] {
  // Kept per shape: a ground read asks for the same footprint's groups for every layer, and the
  // test between two large interlocking parts is quadratic in their vertices.
  const key = `${byHull}|${grouping.maxParts}|${grouping.maxVertices}`
  const known = groupsKept.get(shape)?.get(key)
  if (known) return known
  const made = makeGroups(shape, byHull, grouping)
  if (!groupsKept.has(shape)) groupsKept.set(shape, new Map())
  groupsKept.get(shape)!.set(key, made)
  return made
}

const groupsKept = new WeakMap<Shape, Map<string, Position[][][]>>()

function makeGroups(shape: Shape, byHull: boolean, grouping: PartGrouping): Position[][][] {
  const groups: { rings: Position[][]; shapes: { ring: Printed; box: Box }[]; vertices: number }[] = []
  for (const poly of shapeParts(shape)) {
    const ring = byHull ? hullRing(poly[0]) : poly[0]
    const own = { ring: printed(ring), box: boxOf(printed(ring)) }
    const group = groups.find(
      (g) =>
        g.rings.length < grouping.maxParts &&
        g.vertices + ring.length <= grouping.maxVertices &&
        g.shapes.every((other) => ringsApart(other, own)),
    )
    if (group) {
      group.rings.push(ring)
      group.shapes.push(own)
      group.vertices += ring.length
    } else groups.push({ rings: [ring], shapes: [own], vertices: ring.length })
  }
  return groups.map((g) => g.rings)
}

/** The convex hull of a ring (Andrew's monotone chain), closed. It holds the ring, so it asks for more, never less. */
export function hullRing(ring: Position[]): Position[] {
  const pts = [...new Map(ring.map(([x, y]) => [`${x},${y}`, [x, y] as Position])).values()].sort(
    (a, b) => a[0] - b[0] || a[1] - b[1],
  )
  if (pts.length < 3) return ring
  const cross = (o: Position, a: Position, b: Position) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: Position[]) => {
    const out: Position[] = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  const hull = [...half(pts), ...half([...pts].reverse())]
  return [...hull, hull[0]]
}

/**
 * Every record touching any part of the shape, once each by `keyOf`. `byHull` asks with each part's
 * convex hull instead of its ring: for a layer of a few very detailed polygons (TFLs), where the
 * server times out intersecting a 6,974-vertex part with a 32,214-vertex licence, and the clip later
 * is exact either way. `grouping` puts parts together into one read (`partGroups`); by default each
 * part is read on its own, as before.
 */
export async function readAcrossParts(
  shape: Shape,
  read: (filter: string, seen: number) => Promise<RawFeature[]>,
  geometryField: string,
  keyOf: (f: RawFeature) => string,
  byHull = false,
  grouping: PartGrouping = PER_PART,
): Promise<RawFeature[]> {
  const kept = new Map<string, RawFeature>()
  for (const rings of partGroups(shape, byHull, grouping))
    for (const f of await read(ringsFilter(geometryField, rings), kept.size)) kept.set(keyOf(f), f)
  return [...kept.values()]
}

/**
 * Only the listed fields, whatever else DataBC sent. GeoServer sends a layer's required fields
 * whatever `propertyName` asks for: the range tenure layer always carries `CLIENT_NAME`, and RESULTS
 * its `*_WHO_*` user ids. Every reader strips a record to its own fields as it arrives.
 */
export function keepFields(properties: Record<string, unknown> | null | undefined, fields: readonly string[]) {
  const out: Record<string, unknown> = {}
  for (const f of fields) if (properties && properties[f] !== undefined) out[f] = properties[f]
  return out
}
