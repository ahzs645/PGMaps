/**
 * "On this ground": every legal instrument the catalogue lists (`groundInstruments.ts`) read against
 * a block's footprint on the reviewer's click, `GROUND_READ_CONCURRENCY` layers at a time. Each
 * layer is read once by the shared reader (`src/lib/legal/groundLayerRead.ts`, which the visual
 * quality page's land status checks use too): by the footprint's own parts (`INTERSECTS`, the parts
 * together as one MULTIPOLYGON, by POST; by each part's hull for a layer of a few very detailed
 * polygons), never its box; its records are shared out to the catalogue's
 * instruments by their conditions. A context layer, which holds no instrument, is not read here. An area record is clipped to the footprint in BC Albers with the old forest
 * calculation's overlays; a line is measured and a point counted inside the footprint and within the
 * layer's stated margin of it, read against the footprint grown by that margin. Then the precedent
 * (`precedent.ts`) reads what RESULTS and the other public records hold inside each area instrument
 * found near the block.
 *
 * What comes back is candidates and what the catalogue says each instrument can reach: it never
 * says an instrument applies, that a block may or may not be cut, or that an exception is met. A
 * layer that could not be read is "Not read", never "none". Only the catalogue's fields are kept:
 * DataBC returns a layer's mandatory attributes whatever `propertyName` asks (the range tenure
 * layer's `CLIENT_NAME`, RESULTS' IDIR users), so every record is cut down to the listed fields as
 * it arrives and nothing else is ever held.
 *
 * DOM- and network-free: `fetch` and the overlays (`groundOverlay`, `oldForest.ts`) are passed in.
 */
import {
  datedInstruments,
  emptyAsOfTally,
  plansUnmappedAsOf,
  layerDating,
  rowsAsOf,
  type LayerAsOfTally,
} from '@/lib/legal/groundAsOf'
import { GROUND_CATALOGUE, type GroundCatalogue, type GroundLayer } from '@/lib/legal/groundInstruments'
import {
  isLine,
  isPoint,
  layerInstruments,
  readGroundLayer,
  readPlanRecords,
  shareRows,
  valueText,
  type GroundLayerAnswer,
  type Lines,
  type Points,
} from '@/lib/legal/groundLayerRead'
import type { Shape } from '@/lib/geo/albersOverlay'
import { keepFields, type Fetch, type PartGrouping } from '@/lib/forestry/wfsReads'

export { keepFields, valueText }
import { readPrecedent, PRECEDENT_RADIUS_METRES, type PrecedentRegion } from './precedent'
import {
  MAX_GROUND_FEATURES,
  SLIVER_HA,
  type GroundContextRead,
  type GroundFeature,
  type GroundInstrumentRead,
  type GroundRead,
  type GroundSliver,
  type NearMeasure,
} from './groundRecord'

export { SLIVER_HA }

/**
 * Overlaps smaller than a square metre are the overlay's rounding, not ground, and are left out.
 * Between this and `SLIVER_HA` an overlap is a sliver: named apart, never counted as on the block.
 */
export const MIN_GROUND_OVERLAP_HA = 0.0001
/** Shorter stretches of a line are the overlay's rounding, not a line on the ground, and are left out. */
export const MIN_NEAR_LENGTH_M = 0.01

/** The overlays, passed in (`groundOverlay`, `oldForest.ts`). */
export interface GroundOverlay {
  /** Each shape's overlap with the footprint in hectares, and their dissolved total. */
  measure: (footprint: Shape, others: Shape[]) => { footprintHa: number; eachHa: number[]; coveredHa: number }
  /** The footprint grown by `metres`, in WGS84. */
  grow: (footprint: Shape, metres: number) => Shape
  /** The part of `a` inside `b`, or `null`. */
  clip: (a: Shape, b: Shape) => Shape | null
  /** The hectares each item shares with each region, `[region][item]`; 0 where they share none. */
  overlapHa: (regions: Shape[], items: Shape[]) => number[][]
  /** Each line's length inside the footprint and within `metres` of it, and the same for all joined. */
  lines: (
    footprint: Shape,
    metres: number,
    lines: Lines[],
  ) => { each: { insideM: number; nearM: number }[]; insideM: number; nearM: number }
  /** How many of each record's points lie inside the footprint and within `metres` of it. */
  points: (footprint: Shape, metres: number, points: Points[]) => { insideCount: number; nearCount: number }[]
}

const aborted = (signal: AbortSignal | undefined, e: unknown) =>
  Boolean(signal?.aborted) || (e instanceof Error && e.name === 'AbortError')

/** A DataBC date ("2014-05-12Z") as YYYY-MM-DD, or `null`. */
export const dayOf = (v: unknown) => {
  const m = typeof v === 'string' ? /^\d{4}-\d{2}-\d{2}/.exec(v) : null
  return m ? m[0] : null
}

/** Whether a term that ends on `day` had passed on the day read, as it prints. */
const termState = (day: string, readOn: string | undefined) =>
  !readOn ? '' : day < readOn ? `, ended before the read of ${readOn}` : `, still running on ${readOn}`

/**
 * A record as the catalogue names it; `readOn` says whether a term's end date had passed on the
 * day read. Exported for the tests.
 */
export function describeFeature(layer: GroundLayer, p: Record<string, unknown>, readOn?: string) {
  const spec = layer.feature
  const idParts = spec.id.fields.map((f) => valueText(p[f])).filter((v): v is string => v !== null)
  const fallback = valueText(p[spec.id.fallback])
  const id = idParts.length
    ? `${spec.id.label} ${idParts.join(' ')}`
    : `${spec.id.label} (record ${fallback ?? 'not numbered'})`
  const name = spec.name.length
    ? spec.name
        .map((f) => valueText(p[f]))
        .filter(Boolean)
        .join(' · ') || 'Not named in the layer'
    : (spec.unnamed ?? 'Names not read')
  const details = spec.details.flatMap((d) => {
    const v = d.date ? dayOf(p[d.field]) : valueText(p[d.field])
    if (v === null) return []
    const ends = d.ends ? termState(v, readOn) : ''
    return [`${d.label}: ${v}${d.unit ? ` ${d.unit}` : ''}${ends}`.slice(0, 1000)]
  })
  const identifiers = spec.identifiers.flatMap((i) => {
    const v = valueText(p[i.field])
    return v === null ? [] : [{ label: i.label, value: v.slice(0, 500) }]
  })
  const effective = layer.date ? dayOf(p[layer.date.field]) : null
  return { id: id.slice(0, 200), name: name.slice(0, 500), details, identifiers, ...(effective ? { effective } : {}) }
}

type LayerAnswer<G = Shape> = GroundLayerAnswer<G>

/**
 * Two records in the order DataBC sorts them by the layer's key (numbers by value, text by code
 * point): the last tie-break of every list measured here, so a list never depends on the order the
 * records were read in. A footprint read part by part got them part after part, read with its parts
 * together it gets them in key order; for one part the two are the same, and so is this.
 */
export function byLayerKey(layer: GroundLayer) {
  return (a: { properties: Record<string, unknown> }, b: { properties: Record<string, unknown> }) => {
    const x = a.properties[layer.key]
    const y = b.properties[layer.key]
    if (typeof x === 'number' && typeof y === 'number') return x - y
    const sx = valueText(x) ?? ''
    const sy = valueText(y) ?? ''
    return sx < sy ? -1 : sx > sy ? 1 : 0
  }
}

/**
 * A line or point instrument's share of a layer's records, measured inside the footprint and within
 * the layer's margin of it. Exported for the tests.
 */
export function measureNear(
  layer: GroundLayer,
  rows: LayerAnswer<Lines | Points>['rows'],
  footprint: Shape,
  overlay: GroundOverlay,
  readOn?: string,
): { features: GroundFeature[]; near: NearMeasure } {
  const metres = layer.near?.metres ?? 0
  if (layer.geometry === 'line') {
    const lines = rows.filter((r) => isLine(r.geometry)) as LayerAnswer<Lines>['rows']
    if (!lines.length) return { features: [], near: { metres, insideM: 0, nearM: 0 } }
    const { each } = overlay.lines(
      footprint,
      metres,
      lines.map((r) => r.geometry),
    )
    const kept = lines
      .map((r, i) => ({ r, m: each[i] }))
      .filter(({ m }) => m.nearM >= MIN_NEAR_LENGTH_M)
      .sort((a, b) => b.m.nearM - a.m.nearM || byLayerKey(layer)(a.r, b.r))
    const joined = kept.length
      ? overlay.lines(
          footprint,
          metres,
          kept.map(({ r }) => r.geometry),
        )
      : { insideM: 0, nearM: 0 }
    return {
      features: kept.map(({ r, m }) => ({
        ...describeFeature(layer, r.properties, readOn),
        overlapHa: 0,
        sharePercent: 0,
        near: { metres, insideM: m.insideM, nearM: m.nearM },
      })),
      near: { metres, insideM: joined.insideM, nearM: joined.nearM },
    }
  }
  const points = rows.filter((r) => isPoint(r.geometry)) as LayerAnswer<Points>['rows']
  const counts = points.length
    ? overlay.points(
        footprint,
        metres,
        points.map((r) => r.geometry),
      )
    : []
  const kept = points
    .map((r, i) => ({ r, c: counts[i] }))
    .filter(({ c }) => c.nearCount > 0)
    .sort((a, b) => b.c.insideCount - a.c.insideCount || b.c.nearCount - a.c.nearCount || byLayerKey(layer)(a.r, b.r))
  return {
    features: kept.map(({ r, c }) => ({
      ...describeFeature(layer, r.properties, readOn),
      overlapHa: 0,
      sharePercent: 0,
      near: { metres, insideCount: c.insideCount, nearCount: c.nearCount },
    })),
    near: {
      metres,
      insideCount: kept.reduce((n, { c }) => n + c.insideCount, 0),
      nearCount: kept.reduce((n, { c }) => n + c.nearCount, 0),
    },
  }
}

/**
 * An instrument's share of a layer's records, measured on the footprint. A record sharing less than
 * `SLIVER_HA` with it is a sliver: named in `slivers`, never a feature on the block, never counted
 * in `coveredHa` and never a precedent region. Exported for the tests.
 */
export function measureInstrument(
  layer: GroundLayer,
  rows: LayerAnswer['rows'],
  footprint: Shape,
  footprintHa: number,
  overlay: GroundOverlay,
  readOn?: string,
): { features: (GroundFeature & { geometry: Shape })[]; coveredHa: number; slivers: GroundSliver[] } {
  if (!rows.length) return { features: [], coveredHa: 0, slivers: [] }
  const { eachHa } = overlay.measure(
    footprint,
    rows.map((r) => r.geometry),
  )
  const touching = rows
    .map((r, i) => ({
      row: r,
      ...describeFeature(layer, r.properties, readOn),
      geometry: r.geometry,
      overlapHa: eachHa[i],
    }))
    .filter((f) => f.overlapHa >= MIN_GROUND_OVERLAP_HA)
    .sort((a, b) => b.overlapHa - a.overlapHa || a.id.localeCompare(b.id) || byLayerKey(layer)(a.row, b.row))
    .map(({ row: _row, ...f }) => f)
  const kept = touching.filter((f) => f.overlapHa >= SLIVER_HA)
  const slivers = touching
    .filter((f) => f.overlapHa < SLIVER_HA)
    .map((f) => ({ id: f.id, name: f.name, overlapM2: Math.max(1, Math.round(f.overlapHa * 10_000)) }))
  const coveredHa = !kept.length
    ? 0
    : kept.length === 1
      ? kept[0].overlapHa
      : overlay.measure(
          footprint,
          kept.map((k) => k.geometry),
        ).coveredHa
  return {
    features: kept.map((f) => ({
      ...f,
      sharePercent: footprintHa > 0 ? Math.min(100, (f.overlapHa / footprintHa) * 100) : 0,
    })),
    coveredHa,
    slivers,
  }
}

export type GroundStage =
  | {
      kind: 'layer'
      layer: GroundLayer
      /** Layers whose read had ended when this one started, of `total`. */
      done: number
      total: number
    }
  | { kind: 'precedent'; step: string }

/**
 * Layers read at once. Each layer's read is its own and the results are measured in the
 * catalogue's order, so reading several at once changes no answer; four keeps a block's read below
 * a browser's six connections to one host.
 */
export const GROUND_READ_CONCURRENCY = 4

/**
 * `run` over every item, at most `limit` at once, the results in the items' order. The first
 * rejection (a cancel: `run` keeps every other failure as a result) stops new items starting and is
 * thrown once the items started have settled.
 */
export async function inLanes<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const failures: unknown[] = []
  const lane = async () => {
    while (!failures.length && next < items.length) {
      const i = next++
      try {
        out[i] = await run(items[i])
      } catch (error) {
        failures.push(error)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane))
  if (failures.length) throw failures[0]
  return out
}

type LayerOutcome = { answer: LayerAnswer<Shape | Lines | Points>; note?: string } | { message: string }

/** What a dated read says beside a plan's units when an amendment in effect by then maps none on the block. */
export const unmappedNote = (plans: readonly string[], date: string) =>
  `In effect by ${date} but mapping no unit on the block: ${plans.join('; ')}. It may have taken the block out of the plan; the layer holds some amendments only in part, so the plan decides.`

/**
 * Reads every layer against one footprint, `concurrency` at a time, then measures them in the
 * catalogue's order. A cancel stops every read at once.
 */
export async function readGroundInstruments({
  footprint,
  block,
  schedule,
  shape,
  signature,
  fetch,
  signal,
  overlay,
  readOn,
  asOf,
  onProgress,
  catalogue = GROUND_CATALOGUE,
  withPrecedent = true,
  radiusM = PRECEDENT_RADIUS_METRES,
  grouping,
  concurrency = GROUND_READ_CONCURRENCY,
}: {
  footprint: Shape
  block: string
  schedule: string
  /** The block shape's id and footprint signature, as the read is keyed. */
  shape: string
  signature: string
  fetch: Fetch
  signal?: AbortSignal
  overlay: GroundOverlay
  readOn: string
  /**
   * Read the ground as it stood on this date (`groundAsOf.ts`): each dated layer's records sorted by
   * their dates, the others read as today's map and said so. Absent: today's map.
   */
  asOf?: string
  onProgress?: (stage: GroundStage) => void
  catalogue?: GroundCatalogue
  withPrecedent?: boolean
  radiusM?: number
  /** How the footprint's parts are put into reads (`GROUND_PART_GROUPING` unless given). */
  grouping?: PartGrouping
  /** Layers read at once (`GROUND_READ_CONCURRENCY` unless given). */
  concurrency?: number
}): Promise<GroundRead> {
  const { footprintHa } = overlay.measure(footprint, [])
  const reads: GroundInstrumentRead[] = []
  const regions: PrecedentRegion[] = []
  const context: GroundContextRead[] = []
  const total = catalogue.layers.length
  let done = 0
  // In a dated read a condition holding today's records only is widened, or leaves its instrument out.
  const instrumentsOf = (layer: GroundLayer) =>
    asOf && layer.asOf
      ? datedInstruments(layer, layerInstruments(layer, catalogue))
      : layerInstruments(layer, catalogue)
  const tallies = new Map<string, LayerAsOfTally>()
  const outcomes = await inLanes(catalogue.layers, concurrency, async (layer): Promise<LayerOutcome> => {
    onProgress?.({ kind: 'layer', layer, done, total })
    try {
      const instruments = instrumentsOf(layer)
      if (!layer.context && !instruments.length) return { answer: { status: 'read', rows: [] } }
      // A context layer holds no instrument and is read whole.
      const read = await readGroundLayer({
        layer,
        instruments,
        footprint,
        fetch,
        signal,
        grow: overlay.grow,
        cap: MAX_GROUND_FEATURES,
        grouping,
      })
      if (!asOf) return { answer: read }
      const { rows, tally } = rowsAsOf(layer, read.rows, asOf, (r) => describeFeature(layer, r.properties).id)
      tallies.set(layer.id, tally)
      // A plan is held by the latest amendment mapping a unit on the block; a later one in effect by
      // the date that maps none may have taken the block out. Read the plans whole to name it.
      let note: string | undefined
      if (layer.asOf?.latest && rows.length)
        try {
          const plans = await readPlanRecords({ layer, instruments, held: rows, fetch, signal })
          tally.unmapped = plansUnmappedAsOf(layer, rows, plans, asOf)
          if (tally.unmapped.length) note = unmappedNote(tally.unmapped, asOf)
        } catch (e) {
          if (aborted(signal, e)) throw e
          note = `The plans' later amendments were not checked: ${e instanceof Error && e.message ? e.message.slice(0, 500) : 'the read failed.'}`
        }
      else if (layer.asOf?.latest) tally.unmapped = []
      return { answer: { ...read, rows }, note }
    } catch (e) {
      if (aborted(signal, e)) throw e
      return { message: e instanceof Error && e.message ? e.message.slice(0, 2000) : 'The read failed.' }
    } finally {
      done++
    }
  })
  catalogue.layers.forEach((layer, k) => {
    const outcome = outcomes[k]
    const instruments = instrumentsOf(layer)
    // An instrument a dated read leaves out (a plan submitted today) was not read for the date.
    if (asOf)
      for (const x of layerInstruments(layer, catalogue))
        if (!instruments.some((y) => y.id === x.id))
          reads.push({
            instrument: x.id,
            status: 'read',
            message: `Not read for ${asOf}: ${layer.asOf?.note ?? 'it holds only today’s records.'}`,
            features: [],
            coveredHa: 0,
          })
    // A context layer holds no instrument and no reach: it is read whole for what lies under the
    // block, which the land status review offers as a candidate, and measured like an instrument.
    if (layer.context) {
      context.push(measureContext(layer, outcome, footprint, footprintHa, overlay, readOn))
      return
    }
    if (!('answer' in outcome)) {
      for (const x of instruments)
        reads.push({ instrument: x.id, status: 'failed', message: outcome.message, features: [], coveredHa: 0 })
      return
    }
    const { answer } = outcome
    // Each record goes to the first instrument whose conditions it meets, as the catalogue orders them.
    const shares = shareRows(instruments, answer.rows)
    const truncated =
      answer.status === 'truncated'
        ? `DataBC holds more than ${MAX_GROUND_FEATURES} records here; only the first are listed.`
        : ''
    // A dated read's note on the plans goes with the instruments that hold their units.
    const messageFor = (held: number) => {
      const message = [truncated, held ? (outcome.note ?? '') : ''].filter(Boolean).join(' ')
      return message ? { message } : {}
    }
    for (const x of instruments) {
      if (layer.geometry !== 'area') {
        const { features, near } = measureNear(
          layer,
          shares.get(x.id)! as LayerAnswer<Lines | Points>['rows'],
          footprint,
          overlay,
          readOn,
        )
        reads.push({
          instrument: x.id,
          status: answer.status,
          ...messageFor(features.length),
          features,
          coveredHa: 0,
          near,
        })
        continue
      }
      const { features, coveredHa, slivers } = measureInstrument(
        layer,
        shares.get(x.id)! as LayerAnswer['rows'],
        footprint,
        footprintHa,
        overlay,
        readOn,
      )
      reads.push({
        instrument: x.id,
        status: answer.status,
        ...messageFor(features.length),
        features: features.map(({ geometry: _geometry, ...f }) => f),
        coveredHa,
        slivers,
      })
      for (const f of features)
        regions.push({ instrument: x.id, feature: f.id, effective: f.effective ?? null, geometry: f.geometry })
    }
  })
  const precedent =
    withPrecedent && regions.length
      ? await readPrecedent({
          footprint,
          regions,
          dated: Object.fromEntries(
            catalogue.instruments.map((x) => [x.id, Boolean(catalogue.layers.find((l) => l.id === x.layer)?.date)]),
          ),
          fetch,
          signal,
          overlay,
          radiusM,
          onProgress: (step) => onProgress?.({ kind: 'precedent', step }),
        })
      : undefined
  return {
    block,
    schedule,
    shape,
    footprint: signature,
    readOn,
    footprintHa,
    catalogue: catalogue.version,
    instruments: reads,
    context,
    ...(precedent ? { precedent } : {}),
    ...(asOf
      ? {
          asOf: {
            date: asOf,
            layers: catalogue.layers.map((layer) => ({
              layer: layer.id,
              dating: layerDating(layer),
              ...(tallies.get(layer.id) ?? emptyAsOfTally()),
            })),
          },
        }
      : {}),
  }
}

/** One context layer on the footprint, its records measured as an instrument's are; a failure is recorded, never none. */
function measureContext(
  layer: GroundLayer,
  outcome: LayerOutcome,
  footprint: Shape,
  footprintHa: number,
  overlay: GroundOverlay,
  readOn: string,
): GroundContextRead {
  const failed = (message: string): GroundContextRead => ({
    layer: layer.id,
    status: 'failed',
    message,
    features: [],
    coveredHa: 0,
  })
  if (!('answer' in outcome)) return failed(outcome.message)
  const { answer } = outcome
  const result = {
    layer: layer.id,
    status: answer.status,
    ...(answer.status === 'truncated'
      ? { message: `DataBC holds more than ${MAX_GROUND_FEATURES} records here; only the first are listed.` }
      : {}),
  }
  try {
    if (layer.geometry !== 'area') {
      const measured = measureNear(
        layer,
        answer.rows as LayerAnswer<Lines | Points>['rows'],
        footprint,
        overlay,
        readOn,
      )
      return { ...result, ...measured, coveredHa: 0 }
    }
    const { features, coveredHa, slivers } = measureInstrument(
      layer,
      answer.rows as LayerAnswer['rows'],
      footprint,
      footprintHa,
      overlay,
      readOn,
    )
    return { ...result, features: features.map(({ geometry: _geometry, ...f }) => f), coveredHa, slivers }
  } catch (e) {
    return failed(e instanceof Error && e.message ? e.message.slice(0, 2000) : 'The read failed.')
  }
}
