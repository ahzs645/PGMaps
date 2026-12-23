/** The live DataBC reads behind the open ground map. DOM-free: `fetch` is passed in. */
import type { Shape } from '@/lib/geo/albersOverlay'
import { partGroups, quote, ringsFilter, TOGETHER, wfsPages, wfsRead, type Fetch, type RawFeature } from '../wfsReads'
import { STAND_FIELDS } from './stands'
import type { GroundLayer } from './layers'

export type Bounds = [west: number, south: number, east: number, north: number]
export interface Area {
  name: string
  office?: string
  /** The operating area's own outline, or the box of the map view. */
  shapes: Shape[]
  bounds: Bounds
}
/** Past this the map view is too wide to read stand by stand. */
export const MAX_VIEW_HA = 120_000
const CAP = 10_000
const AREAS = 'pub:WHSE_FOREST_TENURE.BCTS_OPERATING_AREAS_SP'

export const isShape = (g: GeoJSON.Geometry | null): g is Shape => g?.type === 'Polygon' || g?.type === 'MultiPolygon'
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function boundsOf(shapes: readonly Shape[]): Bounds {
  let box: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const s of shapes)
    for (const [lng, lat] of s.type === 'Polygon' ? s.coordinates.flat() : s.coordinates.flat(2))
      box = [Math.min(box[0], lng), Math.min(box[1], lat), Math.max(box[2], lng), Math.max(box[3], lat)]
  return box
}

function areaOf(features: RawFeature[]): Area | undefined {
  const shapes = features.flatMap((f) => (isShape(f.geometry) ? [f.geometry] : []))
  if (!shapes.length) return undefined
  const p = features[0].properties
  const office = text(p.TIMBER_SALES_OFFICE_NAME)
  return { name: text(p.OPERATING_AREA_NAME), ...(office ? { office } : {}), shapes, bounds: boundsOf(shapes) }
}
const areaRead = (filter: string, fetch: Fetch, signal?: AbortSignal) =>
  wfsPages({ fetch, signal, layer: AREAS, filter, sortBy: 'OBJECTID', cap: 500 })

/** A BC Timber Sales operating area by name. Its outline can be several records. */
export async function readArea(name: string, office: string | undefined, fetch: Fetch, signal?: AbortSignal) {
  const area = areaOf(
    await areaRead(
      'OPERATING_AREA_NAME=' + quote(name) + (office ? ' AND TIMBER_SALES_OFFICE_NAME=' + quote(office) : ''),
      fetch,
      signal,
    ),
  )
  if (!area) throw Error('The map has no outline for this operating area.')
  return area
}
/** The operating area a place is in, or undefined where BC Timber Sales has none. */
export async function readAreaAt([lng, lat]: [number, number], fetch: Fetch, signal?: AbortSignal) {
  const point = `INTERSECTS(SHAPE,SRID=4326;POINT(${lng.toFixed(5)} ${lat.toFixed(5)}))`
  const [found] = await areaRead(point, fetch, signal)
  const name = text(found?.properties.OPERATING_AREA_NAME)
  return name ? readArea(name, text(found.properties.TIMBER_SALES_OFFICE_NAME) || undefined, fetch, signal) : undefined
}

const deg = Math.PI / 180
/** The map view as an area, or undefined when it is too wide to read. */
export function viewArea([w, s, e, n]: Bounds): Area | undefined {
  const ha = ((e - w) * 111_320 * Math.cos(((n + s) / 2) * deg) * (n - s) * 110_574) / 10_000
  if (ha > MAX_VIEW_HA) return undefined
  const ring = [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ]
  return { name: 'Map view', shapes: [{ type: 'Polygon', coordinates: [ring] }], bounds: [w, s, e, n] }
}

export interface LayerRead {
  id: string
  /** `part` when DataBC holds more than was read. */
  status: 'read' | 'part' | 'failed'
  features: GeoJSON.Feature<GeoJSON.Geometry, { name: string }>[]
}
/** A DataBC read that has said nothing for this long is asked once more. */
const PATIENCE_MS = 20_000
const joined = new WeakMap<Area, Shape>()
/** An area's parts as one shape, so the filter for it is worked out once. */
function whole(area: Area): Shape {
  const known = joined.get(area)
  if (known) return known
  const shape: Shape = {
    type: 'MultiPolygon',
    coordinates: area.shapes.flatMap((s) => (s.type === 'Polygon' ? [s.coordinates] : s.coordinates)),
  }
  joined.set(area, shape)
  return shape
}
/**
 * Every record that touches the area. It asks with the outline of each part, not one box round them
 * all: the parts of an operating area can be 40 km apart.
 */
async function readTouching(
  area: Area,
  source: {
    layer: string
    geometry: string
    where?: string
    fields: readonly string[]
    key: string
    unsorted?: boolean
    cap: number
  },
  fetch: Fetch,
  signal?: AbortSignal,
) {
  const kept = new Map<string, RawFeature>()
  let truncated = false
  for (const rings of partGroups(whole(area), true, TOGETHER)) {
    const ask = (within: AbortSignal | undefined) =>
      wfsRead({
        fetch,
        signal: within,
        layer: 'pub:' + source.layer,
        filter: ringsFilter(source.geometry, rings) + (source.where ? ` AND (${source.where})` : ''),
        propertyName: source.fields.join(','),
        sortBy: source.unsorted ? '' : source.key,
        cap: source.cap,
        pageSize: 5000,
      })
    const patient = AbortSignal.timeout(PATIENCE_MS)
    const read = await ask(signal ? AbortSignal.any([signal, patient]) : patient).catch(() => {
      signal?.throwIfAborted()
      return ask(signal)
    })
    truncated ||= read.truncated
    for (const f of read.features) kept.set(String(f.properties[source.key] ?? f.id), f)
  }
  return { features: [...kept.values()], truncated }
}

export async function readLayer(
  layer: GroundLayer,
  area: Area,
  fetch: Fetch,
  signal?: AbortSignal,
): Promise<LayerRead> {
  try {
    const reads = await Promise.all(
      layer.sources.map(async ({ layer: typeName, geometry, where, name, unsorted }) => {
        const { features, truncated } = await readTouching(
          area,
          {
            layer: typeName,
            geometry,
            where,
            fields: ['OBJECTID', ...(name ? [name] : []), geometry],
            key: 'OBJECTID',
            unsorted,
            cap: CAP,
          },
          fetch,
          signal,
        )
        return {
          truncated,
          // Only the geometry and the one named field are kept, whatever else was sent.
          features: features.flatMap((f) =>
            f.geometry
              ? [
                  {
                    type: 'Feature' as const,
                    geometry: f.geometry,
                    properties: { name: name ? String(f.properties[name] ?? '').trim() : '' },
                  },
                ]
              : [],
          ),
        }
      }),
    )
    return {
      id: layer.id,
      status: reads.some((r) => r.truncated) ? 'part' : 'read',
      features: reads.flatMap((r) => r.features),
    }
  } catch (e) {
    if (signal?.aborted) throw e
    return { id: layer.id, status: 'failed', features: [] }
  }
}

/** Reads every layer a few at a time, handing each over as it arrives. */
export async function readLayers(
  layers: readonly GroundLayer[],
  area: Area,
  fetch: Fetch,
  signal: AbortSignal,
  onRead: (read: LayerRead) => void,
) {
  const waiting = [...layers]
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) onRead(await readLayer(next, area, fetch, signal))
    }),
  )
}

/** The forest inventory's stands over the area. */
export const readStands = (area: Area, fetch: Fetch, signal?: AbortSignal) =>
  readTouching(
    area,
    {
      layer: 'WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY',
      geometry: 'GEOMETRY',
      fields: STAND_FIELDS,
      key: 'FEATURE_ID',
      cap: 20_000,
    },
    fetch,
    signal,
  )
