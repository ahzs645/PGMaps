/**
 * One ground catalogue layer (`groundInstruments.ts`) read against a footprint: the one reader the
 * block planner's *On this ground* and the visual quality page's land status checks share, so a
 * layer, its fields, its filter and its margin are defined once, in the catalogue.
 *
 * The layer is read by the footprint's own parts (`INTERSECTS` with each part's outer ring, by POST,
 * through `src/lib/forestry/wfsReads.ts`; by each part's hull for a layer of a few very detailed
 * polygons), never its box: the parts together as one MULTIPOLYGON (`GROUND_PART_GROUPING`), asked
 * again part by part where that read fails or stops at its cap, so the records kept are the parts'
 * own. Every instrument's conditions are joined by OR (a context layer, which
 * no instrument names, is read whole). A line or point layer is read against the footprint grown by
 * its stated margin. A layer with gates (`within`, the FPPR's listed pine areas) is read only where
 * the footprint meets a gate's record, each gate asked the same way. Every record is cut to the
 * catalogue's fields as it arrives (`keepFields`): DataBC returns a layer's mandatory attributes whatever `propertyName` asks, and nothing else is
 * ever held. What a tool measures on the records it gets back is its own.
 *
 * A read DataBC does not answer throws; the caller reads that as *Not read*, never as none.
 *
 * DOM- and network-free: `fetch` and the footprint's growing are passed in.
 */
import type { LineString, MultiLineString, MultiPoint, Point } from 'geojson'
import {
  keepFields,
  partGroups,
  PER_PART,
  readAcrossParts,
  ringsFilter,
  TOGETHER,
  wfsRead,
  type Fetch,
  type PartGrouping,
  type RawFeature,
  type Shape,
} from '@/lib/forestry/wfsReads'
import {
  conditionCql,
  GROUND_CATALOGUE,
  layerCql,
  matches,
  type GroundCatalogue,
  type GroundInstrument,
  type GroundLayer,
} from './groundInstruments'
import { planCheckFields } from './groundAsOf'

/** A line or point layer is asked for a little more than its margin: the ring is rounded to about a metre. */
export const NEAR_READ_SLACK_METRES = 2

export type Lines = LineString | MultiLineString
export type Points = Point | MultiPoint
export type GroundGeometry = Shape | Lines | Points

export const isArea = (g: RawFeature['geometry']): g is Shape => g?.type === 'Polygon' || g?.type === 'MultiPolygon'
export const isLine = (g: RawFeature['geometry']): g is Lines =>
  g?.type === 'LineString' || g?.type === 'MultiLineString'
export const isPoint = (g: RawFeature['geometry']): g is Points => g?.type === 'Point' || g?.type === 'MultiPoint'
const ofKind = (layer: GroundLayer) =>
  layer.geometry === 'line' ? isLine : layer.geometry === 'point' ? isPoint : isArea

/** A value as text: a trimmed string or a finite number, else `null`. */
export const valueText = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : null

/** The instruments the catalogue reads from a layer, in its order; none for a context layer. */
export const layerInstruments = (layer: GroundLayer, catalogue: GroundCatalogue = GROUND_CATALOGUE) =>
  catalogue.instruments.filter((x) => x.layer === layer.id)

export interface GroundRow<G = GroundGeometry> {
  properties: Record<string, unknown>
  geometry: G
}

export interface GroundLayerAnswer<G = GroundGeometry> {
  /** `truncated`: DataBC holds more records against the footprint than `cap`; only the first are kept. */
  status: 'read' | 'truncated'
  rows: GroundRow<G>[]
  /** The layer has gates (`within`) and the footprint met none: the layer itself was not asked. */
  outsideGates?: true
}

/**
 * How *On this ground* puts a footprint's parts into reads: together, as one MULTIPOLYGON a read
 * (`partGroups`). A block of fourteen parts took 131 s part by part on 28 November 2026, nearly all of
 * it four layers DataBC answers in about 3 s a request whatever the shape (parks, development units,
 * TFLs, the visual inventory); together it asks each layer once. A grouped read that DataBC does not
 * answer, or that comes back past its cap, is asked again part by part, so what is kept is exactly
 * what the parts give.
 */
export const GROUND_PART_GROUPING: PartGrouping = TOGETHER

const aborted = (signal: AbortSignal | undefined, e: unknown) =>
  Boolean(signal?.aborted) || (e instanceof Error && e.name === 'AbortError')

/** Whether a grouping asks any read for more than one part of the shape. */
const groups = (footprint: Shape, byHull: boolean, grouping: PartGrouping) =>
  partGroups(footprint, byHull, grouping).some((rings) => rings.length > 1)

/**
 * Whether the footprint meets a record of any of the layer's gates, asked in order by the
 * footprint's own parts (each part's ring, or its hull for a `byHull` gate, put together by
 * `grouping`); the first record found ends it. Only the gate's own field is asked for, never its
 * geometry: a gate is a TSA or a TFL, and asking with its shape sent the whole Prince George TSA
 * (5.3 MB) once per part, 75 MB for a block of fourteen parts in the back-test of 27 November 2026.
 * Nothing of its records is kept. A gate DataBC does not answer throws, as the layer's read would;
 * asked with parts together, it is first asked again part by part.
 */
export async function withinGates({
  layer,
  footprint,
  fetch,
  signal,
  grouping = GROUND_PART_GROUPING,
}: {
  layer: GroundLayer
  footprint: Shape
  fetch: Fetch
  signal?: AbortSignal
  grouping?: PartGrouping
}): Promise<boolean> {
  for (const gate of layer.within?.any ?? []) {
    const byHull = gate.byHull === true
    const ask = async (by: PartGrouping) => {
      for (const rings of partGroups(footprint, byHull, by)) {
        const { features } = await wfsRead({
          fetch,
          signal,
          layer: gate.typeName,
          filter: `${ringsFilter(gate.geometryField, rings)} AND ${conditionCql({ field: gate.field, in: gate.in })}`,
          propertyName: gate.field,
          sortBy: gate.field,
          cap: 1,
        })
        if (features.some((f) => gate.in.includes(valueText(keepFields(f.properties, [gate.field])[gate.field]) ?? '')))
          return true
      }
      return false
    }
    let inside: boolean
    try {
      inside = await ask(grouping)
    } catch (e) {
      if (aborted(signal, e) || !groups(footprint, byHull, grouping)) throw e
      inside = await ask(PER_PART)
    }
    if (inside) return true
  }
  return false
}

/**
 * Reads one layer against a footprint: the records of `instruments` (all of a context layer's),
 * each kept once across the footprint's parts, cut to the layer's fields, of the layer's geometry
 * kind, at most `cap`.
 */
export async function readGroundLayer({
  layer,
  instruments,
  footprint,
  fetch,
  signal,
  grow,
  cap,
  grouping = GROUND_PART_GROUPING,
}: {
  layer: GroundLayer
  /** The instruments to read the layer for; empty only for a context layer. */
  instruments: readonly GroundInstrument[]
  footprint: Shape
  fetch: Fetch
  signal?: AbortSignal
  /** The footprint grown by `metres`, WGS84: needed only for a line or point layer. */
  grow?: (footprint: Shape, metres: number) => Shape
  cap: number
  /** How the footprint's parts are put into reads; `PER_PART` asks each part on its own, as before. */
  grouping?: PartGrouping
}): Promise<GroundLayerAnswer> {
  if (!layer.context && !instruments.length) throw Error(`No instrument reads ${layer.id}.`)
  if (layer.context && instruments.length) throw Error(`${layer.id} is a context layer: no instrument reads it.`)
  if (instruments.some((x) => x.layer !== layer.id)) throw Error(`An instrument given is not read from ${layer.id}.`)
  if (layer.near && !grow) throw Error(`${layer.id} is read within ${layer.near.metres} m: pass grow.`)
  if (layer.within && !(await withinGates({ layer, footprint, fetch, signal, grouping })))
    return { status: 'read', rows: [], outsideGates: true }
  const where = instruments.length ? layerCql(instruments) : null
  const asked = layer.near && grow ? grow(footprint, layer.near.metres + NEAR_READ_SLACK_METRES) : footprint
  const byHull = layer.byHull === true
  const read = async (by: PartGrouping) => {
    let truncated = false
    // Records already kept from an earlier read are not asked for again (`seenClause`).
    const seen: unknown[] = []
    const raw = await readAcrossParts(
      asked,
      async (intersects) => {
        const exclude = seenClause(layer.key, seen)
        const answer = await wfsRead({
          fetch,
          signal,
          layer: layer.typeName,
          filter: [intersects, where, exclude].filter(Boolean).join(' AND '),
          propertyName: [...layer.fields, layer.geometryField].join(','),
          sortBy: layer.key,
          cap,
        })
        truncated ||= answer.truncated
        const kept = answer.features.map((f) => ({ ...f, properties: keepFields(f.properties, layer.fields) }))
        for (const f of kept) seen.push(f.properties[layer.key])
        return kept
      },
      layer.geometryField,
      (f) => valueText(f.properties[layer.key]) ?? JSON.stringify(f.properties),
      byHull,
      by,
    )
    return { raw, truncated: truncated || raw.length > cap }
  }
  // Parts asked together give the same records as part by part, unless the read stops at its cap:
  // then which are kept would depend on how the parts were put together, so it is asked part by part.
  const together = groups(asked, byHull, grouping)
  let answer: Awaited<ReturnType<typeof read>>
  try {
    answer = await read(grouping)
  } catch (e) {
    if (aborted(signal, e) || !together) throw e
    answer = await read(PER_PART)
  }
  if (answer.truncated && together) answer = await read(PER_PART)
  const kind = ofKind(layer)
  return {
    status: answer.truncated ? 'truncated' : 'read',
    rows: answer.raw
      .slice(0, cap)
      .filter((f) => kind(f.geometry))
      .map((f) => ({ properties: f.properties, geometry: f.geometry as GroundGeometry })),
  }
}

/** At most this many records of the plans on a block a plan-wide check reads; past it the check is not made. */
export const MAX_PLAN_CHECK_ROWS = 5000

const literal = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v)
    ? String(v)
    : typeof v === 'string' && v.trim()
      ? `'${v.replace(/'/g, "''")}'`
      : null

/**
 * Every record of the plans the block's records belong to (a layer's `asOf.latest` groups), anywhere,
 * by the read's own conditions (`instruments`, a dated read's), with only the fields the check reads
 * (`planCheckFields`): never a shape, never a name. One read for all the plans, for
 * `plansUnmappedAsOf` (`groundAsOf.ts`). A read that stops at `MAX_PLAN_CHECK_ROWS` throws: the check
 * is then not made, and the read says so.
 */
export async function readPlanRecords({
  layer,
  instruments,
  held,
  fetch,
  signal,
}: {
  layer: GroundLayer
  instruments: readonly GroundInstrument[]
  held: readonly { properties: Record<string, unknown> }[]
  fetch: Fetch
  signal?: AbortSignal
}): Promise<Record<string, unknown>[]> {
  const by = layer.asOf?.latest?.by
  if (!by || !held.length) return []
  const plans = new Map<string, string>()
  for (const { properties: p } of held) {
    const values = by.map((f) => literal(p[f]))
    if (values.some((v) => v === null)) continue
    const clause = by.map((f, i) => `${f} = ${values[i]}`).join(' AND ')
    plans.set(clause, by.length === 1 ? values[0]! : `(${clause})`)
  }
  if (!plans.size) return []
  const which =
    by.length === 1 ? `${by[0]} IN (${[...plans.values()].join(',')})` : `(${[...plans.values()].join(' OR ')})`
  const conditions = layerCql(instruments)
  const fields = planCheckFields(layer)
  const answer = await wfsRead({
    fetch,
    signal,
    layer: layer.typeName,
    filter: conditions ? `${which} AND ${conditions}` : which,
    propertyName: fields.join(','),
    sortBy: layer.key,
    cap: MAX_PLAN_CHECK_ROWS,
  })
  if (answer.truncated)
    throw Error(
      `DataBC holds more than ${MAX_PLAN_CHECK_ROWS.toLocaleString()} records of the plans here, so their later amendments were not checked.`,
    )
  return answer.features.map((f) => keepFields(f.properties, fields))
}

/** At most this many keys a read leaves out by name: past it, a part asks for everything and the reader keeps each record once. */
export const MAX_EXCLUDED_KEYS = 300

/**
 * A CQL clause leaving out the records already kept from an earlier part of the footprint, by the
 * layer's key, or `null` when there are none (or too many to name). A footprint of many parts under
 * one large polygon (a forest development unit, a legal objective, a TSA-wide order) was sent that
 * polygon once a part: 50 MB of development units for a block of fourteen parts in the back-test of
 * 27 November 2026. A key of no usable value is not named; that record is only kept once, as before.
 */
export function seenClause(key: string, values: readonly unknown[]): string | null {
  const literals = [
    ...new Set(
      values.flatMap((v) =>
        typeof v === 'number' && Number.isFinite(v)
          ? [String(v)]
          : typeof v === 'string' && v.trim()
            ? [`'${v.replace(/'/g, "''")}'`]
            : [],
      ),
    ),
  ]
  if (!literals.length || literals.length > MAX_EXCLUDED_KEYS) return null
  return `NOT (${key} IN (${literals.join(',')}))`
}

/** Each record to the first instrument whose conditions it meets, in the order given; a record none meets is left out. */
export function shareRows<R extends { properties: Record<string, unknown> }>(
  instruments: readonly GroundInstrument[],
  rows: readonly R[],
): Map<string, R[]> {
  const shares = new Map<string, R[]>(instruments.map((x) => [x.id, []]))
  for (const row of rows) {
    const owner = instruments.find((x) => matches(x.where, row.properties))
    if (owner) shares.get(owner.id)!.push(row)
  }
  return shares
}
