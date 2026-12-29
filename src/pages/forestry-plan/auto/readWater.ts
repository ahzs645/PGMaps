/**
 * Reads the streams, rivers, wetlands and lakes mapped on and beside a block, the width each stream
 * is worked out to have, and measures the strips their classes keep (`water.ts`). The lines and
 * outlines are the province's Freshwater Atlas. The widths come from the public FWA API, and a read
 * without them still finds the water. Only a box round the block is sent.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import TopologyPreservingSimplifier from 'jsts/org/locationtech/jts/simplify/TopologyPreservingSimplifier.js'
import {
  area,
  intersection,
  linesNearFootprint,
  manyUnion,
  polygonal,
  robust,
  SQ_M_PER_HA,
  toAlbers,
  toLngLat,
  type Shape,
} from '@/lib/geo/albersOverlay'
import { ringFilter, wfsPages, type Fetch, type RawFeature } from '@/lib/forestry/wfsReads'
import { FWA_API, fwaApiUrl } from '@/lib/watershed/fwaApi'
import { modelledChannelWidthM, parseFwaWidthSegment } from '@/lib/watershed/modelledWidth'
import { boxRing, isShape, number, text } from './boxes'
import {
  lakeClass,
  NARROW_M,
  reserveWidths,
  streamClasses,
  wetlandClass,
  wetlandComplexes,
  WIDEST_M,
  ZONES,
  type WaterBody,
  type StreamSplit,
  type WaterFacts,
} from './water'

/** Flowing streams drawn as one line. The atlas's lines through wide rivers and lakes are left to their outlines. */
const STREAM_LINES = [1000, 1050, 1100, 1150, 2000, 2300]
/** Wetlands are read this far out, since several close together can count as one large one. */
const COMPLEX_M = 400
/** A mapped river with no width on record. The atlas draws two banks from about this width. */
const RIVER_M = 20

interface Found extends WaterBody {
  /** Its line or outline, in BC Albers. */
  shape: Geometry
  /** From a line to its bank. */
  halfM: number
  lines?: GeoJSON.Position[][]
}
type Line = GeoJSON.LineString | GeoJSON.MultiLineString
const isLine = (g: RawFeature['geometry']): g is Line => g?.type === 'LineString' || g?.type === 'MultiLineString'

interface Width {
  metres: number
  field: boolean
}
/** Each stream piece's width, by its number in the atlas and by the river it belongs to. */
async function readWidths(ring: GeoJSON.Position[], fetch: Fetch, signal?: AbortSignal) {
  const [west, south] = ring[0]
  const [east, north] = ring[2]
  const response = await fetch(
    fwaApiUrl(`${FWA_API}/collections`, 'whse_basemapping.fwa_streams_vw', {
      bbox: [west, south, east, north].map((n) => n.toFixed(5)).join(','),
      properties:
        'linear_feature_id,blue_line_key,stream_order,gradient,upstream_area_ha,map_upstream,channel_width,channel_width_source',
      limit: '5000',
    }),
    { signal },
  )
  if (!response.ok) throw Error('Stream widths could not be read.')
  const { features } = (await response.json()) as { features?: unknown[] }
  if (!Array.isArray(features)) throw Error('Stream widths could not be read.')
  const pieces = new Map<number, Width>()
  const rivers = new Map<number, number>()
  for (const feature of features) {
    const s = parseFwaWidthSegment(feature)
    if (!s) continue
    const metres = s.channelWidthM ?? modelledChannelWidthM(s.upstreamAreaHa ?? 0, s.mapUpstreamMm ?? 0)
    if (!metres) continue
    pieces.set(s.linearFeatureId, { metres, field: /^FIELD/.test(s.channelWidthSource ?? '') })
    rivers.set(s.blueLineKey, Math.max(rivers.get(s.blueLineKey) ?? 0, metres))
  }
  return { pieces, rivers }
}

async function readZone(ring: GeoJSON.Position[], fetch: Fetch, signal?: AbortSignal) {
  const [west, south] = ring[0]
  const [east, north] = ring[2]
  const at = `${((west + east) / 2).toFixed(5)} ${((south + north) / 2).toFixed(5)}`
  const [found] = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_VEGETATION.BEC_BIOGEOCLIMATIC_POLY',
    filter: `INTERSECTS(GEOMETRY,SRID=4326;POINT(${at}))`,
    propertyName: 'ZONE,SUBZONE,OBJECTID',
    sortBy: 'OBJECTID',
    cap: 5,
  })
  const zone = text(found?.properties.ZONE)
  return zone ? { zone, subzone: text(found.properties.SUBZONE) ?? '' } : undefined
}

/** Everything whose zones could reach the block, with its full shape. */
async function readBodies(block: Shape, fetch: Fetch, signal?: AbortSignal) {
  const ring = boxRing([block], WIDEST_M + 30)
  const outlines = async (layer: string, within: GeoJSON.Position[]) =>
    (
      await wfsPages({
        fetch,
        signal,
        layer: 'pub:WHSE_BASEMAPPING.' + layer,
        filter: ringFilter('GEOMETRY', within),
        propertyName: 'GEOMETRY,WATERBODY_KEY,AREA_HA,GNIS_NAME_1,BLUE_LINE_KEY,WATERBODY_POLY_ID',
        sortBy: 'WATERBODY_POLY_ID',
        cap: 2000,
      })
    ).flatMap(({ geometry, properties: p }) =>
      isShape(geometry)
        ? [
            {
              shape: toAlbers(geometry),
              ha: number(p.AREA_HA) ?? 0,
              name: text(p.GNIS_NAME_1),
              river: number(p.BLUE_LINE_KEY),
              key: String(p.WATERBODY_KEY ?? p.WATERBODY_POLY_ID),
            },
          ]
        : [],
    )
  const [lines, rivers, wetlands, lakes, widths] = await Promise.all([
    wfsPages({
      fetch,
      signal,
      layer: 'pub:WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP',
      filter: `${ringFilter('GEOMETRY', ring)} AND EDGE_TYPE IN (${STREAM_LINES.join(',')})`,
      propertyName: 'GEOMETRY,LINEAR_FEATURE_ID,BLUE_LINE_KEY,STREAM_ORDER,GNIS_NAME',
      sortBy: 'LINEAR_FEATURE_ID',
      cap: 5000,
    }),
    outlines('FWA_RIVERS_POLY', ring),
    outlines('FWA_WETLANDS_POLY', boxRing([block], COMPLEX_M)),
    outlines('FWA_LAKES_POLY', ring),
    readWidths(ring, fetch, signal).catch(() => {
      signal?.throwIfAborted()
      return undefined
    }),
  ])
  const sized = wetlands.length || lakes.length
  // Only the size classes turn on the zone, and most ground is outside the dry ones.
  const zone = sized
    ? await readZone(ring, fetch, signal).catch(() => {
        signal?.throwIfAborted()
        return undefined
      })
    : undefined

  const own = toAlbers(block)
  const gap = (shape: Geometry) => DistanceOp.distance(own, shape) as number
  const found: Found[] = []
  const streams = new Map<
    string,
    { lines: Line[]; body: Pick<Found, 'class' | 'could' | 'name' | 'halfM'> & Partial<Found> }
  >()
  for (const { geometry, properties: p } of lines) {
    if (!isLine(geometry)) continue
    const width = widths?.pieces.get(Number(p.LINEAR_FEATURE_ID))
    const classes = streamClasses(width?.metres, number(p.STREAM_ORDER), { field: width?.field })
    const key = [p.BLUE_LINE_KEY, classes.class, classes.could].join('|')
    const held = streams.get(key)
    if (held) {
      held.lines.push(geometry)
      // The widest piece speaks for the stream, so its bank is not put too close.
      if (width && width.metres > (held.body.widthM ?? 0))
        Object.assign(held.body, { widthM: width.metres, halfM: width.metres / 2 })
    } else
      streams.set(key, {
        lines: [geometry],
        body: {
          ...classes,
          name: text(p.GNIS_NAME),
          halfM: (width?.metres ?? 0) / 2,
          ...(width ? { widthM: width.metres } : {}),
          ...(width?.field ? { field: true as const } : {}),
        },
      })
  }
  for (const { lines, body } of streams.values()) {
    const line = {
      type: 'MultiLineString' as const,
      coordinates: lines.flatMap((l) => (l.type === 'LineString' ? [l.coordinates] : l.coordinates)),
    }
    const shape = toAlbers(line)
    const insideM = linesNearFootprint(block, 0, [line]).insideM
    found.push({
      kind: 'stream',
      ...body,
      lines: line.coordinates,
      shape,
      metres: gap(shape),
      ...(insideM >= 1 ? { insideM } : {}),
    })
  }
  const outline = (kind: Found['kind'], { shape, name, ha }: (typeof rivers)[number], rest: Partial<Found>) => {
    const inside = area(intersection(own, shape)) / SQ_M_PER_HA
    found.push({
      kind,
      ...(name ? { name } : {}),
      ...(kind === 'river' ? {} : { ha }),
      ...rest,
      shape,
      halfM: 0,
      metres: gap(shape),
      ...(inside > 0.001 ? { insideHa: inside } : {}),
    })
  }
  for (const r of rivers) {
    const widthM = widths?.rivers.get(r.river ?? NaN) ?? RIVER_M
    outline('river', r, { widthM, ...streamClasses(widthM, undefined, { river: true }) })
  }
  const complexes = wetlandComplexes(
    wetlands.map((w) => w.ha),
    (a, b) => DistanceOp.distance(wetlands[a].shape, wetlands[b].shape) as number,
  )
  wetlands.forEach((w, i) => outline('wetland', w, { class: complexes.has(i) ? 'W5' : wetlandClass(w.ha, zone) }))
  for (const l of lakes) outline('lake', l, { class: lakeClass(l.ha, zone) })
  return {
    own,
    noWidths: !widths && streams.size > 0,
    // Water too small or too far to keep anything on this block is left out.
    found: found.filter((b) => {
      const reach = [b.class, ...(b.could ?? [])].flatMap((c) => (c ? ZONES[c].reserveM + ZONES[c].managementM : []))
      return b.insideM || b.insideHa || b.metres - b.halfM < Math.max(0, ...reach)
    }),
  }
}

/** About a metre, which a sketch cannot show. */
const round = (degrees: number) => Number(degrees.toFixed(5))

const grown = (b: Found, metres: number) =>
  b.halfM + metres > 0 ? (BufferOp.bufferOp(b.shape, b.halfM + metres) as Geometry) : b.shape
/** Water and the strip kept beside it. Without a strip only a wetland, lake or river itself is kept. */
const kept = (found: readonly Found[], width: 'likely' | 'least' | 'most') =>
  found.flatMap((b) => {
    const metres = reserveWidths(b)[width]
    if (metres > 0) return [grown(b, metres)]
    return b.kind !== 'stream' && (b.class || b.kind === 'river') ? [b.shape] : []
  })

/** The likely reserves and the water in them, for taking out of the block. */
export async function readReserves(block: Shape, fetch: Fetch, signal?: AbortSignal): Promise<Shape[]> {
  const { found } = await readBodies(block, fetch, signal)
  return kept(found, 'likely').map(toLngLat)
}

/** A stream with no reserve still parts the ground each side of it, so its line is given this much width. */
const LINE_M = 1
/** How far past the block its rivers, wetlands and lakes are kept to draw. */
const DRAWN_M = 500
/** Pieces smaller than this are slivers along a bank, not ground anyone would count. */
const LEAST_PIECE_HA = 0.1
/** A corner that tapers to a point is not a strip. */
const LEAST_STRIP_HA = 0.5
/** What is left between the streams once their likely reserves are kept. */
function splitBy(own: Geometry, found: readonly Found[]): StreamSplit {
  const away = manyUnion(
    found.flatMap((b) => {
      const metres = Math.max(reserveWidths(b).likely, b.kind === 'stream' ? LINE_M : 0)
      if (metres > 0) return [grown(b, metres)]
      return b.kind !== 'stream' ? [b.shape] : []
    }),
  )
  const cut = (from: Geometry, take: Geometry | null) =>
    take ? robust((a, b) => OverlayOp.difference(a, b) as Geometry, from, take) : from
  const rest = polygonal(cut(own, away))
  const parts = Array.from({ length: rest.getNumGeometries() }, (_, i) => rest.getGeometryN(i) as Geometry)
  const hectares = (g: Geometry | null) => area(g) / SQ_M_PER_HA
  // Shrinking and growing back by half the width drops whatever is narrower than it.
  const wide = BufferOp.bufferOp(BufferOp.bufferOp(rest, -NARROW_M / 2), NARROW_M / 2) as Geometry
  // Rounded corners go too, so only strips that lose real ground count.
  const thin = polygonal(cut(rest, area(wide) > 0 ? wide : null))
  let narrowHa = 0
  for (let i = 0; i < thin.getNumGeometries(); i++) {
    const strip = hectares(thin.getGeometryN(i) as Geometry)
    if (strip >= LEAST_STRIP_HA) narrowHa += strip
  }
  return {
    pieces: parts
      .map(hectares)
      .filter((v) => v >= LEAST_PIECE_HA)
      .sort((a, b) => b - a),
    narrowHa,
  }
}

export async function readWater(block: Shape, fetch: Fetch, signal?: AbortSignal): Promise<WaterFacts> {
  const { own, found, noWidths } = await readBodies(block, fetch, signal)
  const inside = (shapes: Geometry[]) => {
    const all = manyUnion(shapes)
    return all && intersection(own, all)
  }
  const hectares = (g: Geometry | null) => area(g) / SQ_M_PER_HA
  const reserve = inside(kept(found, 'likely'))
  const zones = inside(
    found.flatMap((b) => {
      const zone = b.class && ZONES[b.class]
      return zone && zone.reserveM + zone.managementM > 0 ? [grown(b, zone.reserveM + zone.managementM)] : []
    }),
  )
  // Drawn past the block as well: a river 20 m away sets its reserve, and a map without it reads as none.
  const wide = manyUnion(found.filter((b) => b.kind !== 'stream').map((b) => b.shape))
  const ponds = wide && intersection(BufferOp.bufferOp(own, DRAWN_M) as Geometry, wide)
  const thin = (g: Geometry) => toLngLat(TopologyPreservingSimplifier.simplify(g, 2) as Geometry)
  return {
    bodies: found
      .map(({ shape: _shape, halfM: _half, lines: _lines, ...b }) => ({
        ...b,
        ...(b.widthM === undefined ? {} : { widthM: Number(b.widthM.toFixed(1)) }),
        metres: Math.round(b.metres),
      }))
      .sort((a, b) => a.metres - b.metres || (b.insideM ?? 0) - (a.insideM ?? 0)),
    reserveHa: hectares(reserve),
    leastHa: hectares(inside(kept(found, 'least'))),
    mostHa: hectares(inside(kept(found, 'most'))),
    // Inside the reserve strips, and in the water, the management zone gives way.
    managementHa: Math.max(0, hectares(zones) - hectares(reserve)),
    split: splitBy(own, found),
    ...(reserve ? { reserve: thin(reserve) } : {}),
    ...(ponds ? { ponds: thin(ponds) } : {}),
    drawnM: DRAWN_M,
    lines: found.flatMap((b) => (b.lines ?? []).map((l) => l.map(([x, y]) => [round(x), round(y)]))),
    ...(noWidths ? { noWidths: true as const } : {}),
  }
}
