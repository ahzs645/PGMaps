/**
 * Takes ground that is closed to harvest, or that another company has published, out of a block. The project keeps no shapes of the orders it
 * read, so they are read again, taken away from the block, and the rest is offered as a new version of
 * it. The version it had stays in the plan.
 *
 * DOM-free. `fetch` is passed in.
 */
import type { Geometry } from 'jsts/org/locationtech/jts/geom'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import {
  area,
  intersects,
  linesNearFootprint,
  manyUnion,
  partsReaching,
  polygonal,
  robust,
  SQ_M_PER_HA,
  toAlbers,
  toLngLat,
  withoutStrips,
  type Shape,
} from '@/lib/geo/albersOverlay'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { isUnsoldBcts, LEAST_OVERLAP_HA, PUBLISHED } from './auto/published'
import { DEFERRALS, RAREST, readDeferralShapes, readRarestShapes } from './auto/deferrals'
import { readTheirBlocks } from './auto/readBeside'
import { readReserves } from './auto/readWater'
import { RESERVES } from './auto/water'
import { groundInstrument, groundLayer, type GroundLayer } from '@/lib/legal/groundInstruments'
import { layerInstruments, readGroundLayer, shareRows } from '@/lib/legal/groundLayerRead'
import { MAX_GROUND_FEATURES } from '@/lib/legal/ground/groundRecord'
import { addShape, removeShape, setEntry } from '../block-planning/edits'
import { entryOf } from '../block-planning/fieldPlan'
import type { Plan, ScheduleEntry } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { samePick, selection } from './selection'

/** A part smaller than this is not worth a harvest of its own, so it is left out too. */
export const LEAST_PART_HA = 0.5
/** A part smaller than this may not be worth logging on its own, so leaving it out is offered. PGMaps' own figure. */
export const SMALL_PART_HA = 2
/** A strip of forest narrower than this beside the ground taken out is left out with it. PGMaps' own figure. */
const LEAST_STRIP_M = 4

export interface Cut {
  /** What is left of the block, or null when nothing worth harvesting is. */
  geometry: Shape | null
  hectares: number
  parts: number
  /** Closed ground taken out. */
  closedHa: number
  /** Leftover parts under `LEAST_PART_HA` and strips under `LEAST_STRIP_M`, taken out as well. */
  smallHa: number
  /** Each part left, largest first. */
  sizes: number[]
  /** The same without parts under `SMALL_PART_HA`, where the cut left one of those beside a larger part. */
  larger?: { geometry: Shape; hectares: number; parts: number }
}

export function takeOut(footprint: Shape, closed: readonly Shape[]): Cut {
  const block = toAlbers(footprint)
  const away = manyUnion(
    closed.flatMap((g) => {
      const near = partsReaching(g, footprint)
      return near ? [toAlbers(near)] : []
    }),
  )
  const rest = away ? robust((a, b) => OverlayOp.difference(a, b) as Geometry, block, away) : block
  // A small part the block already had, clear of the closed ground, was drawn on purpose and stays.
  const each = (g: Geometry) => {
    const all = polygonal(g)
    return Array.from({ length: all.getNumGeometries() }, (_, i) => all.getGeometryN(i))
  }
  const before = each(block)
  const untouched = (p: Geometry) => before.some((b) => Math.abs(area(b) - area(p)) < 1 && intersects(b, p))
  const parts = each(rest).flatMap((p) => (untouched(p) ? [p] : each(withoutStrips(p, LEAST_STRIP_M))))
  const worth = parts.filter((p) => area(p) / SQ_M_PER_HA >= LEAST_PART_HA || untouched(p))
  const left = manyUnion(worth)
  const larger = worth.filter((p) => area(p) / SQ_M_PER_HA >= SMALL_PART_HA || untouched(p))
  const main = manyUnion(larger)
  const hectares = area(left) / SQ_M_PER_HA
  return {
    geometry: left && toLngLat(left),
    hectares,
    parts: worth.length,
    closedHa: (area(block) - area(rest)) / SQ_M_PER_HA,
    smallHa: Math.max(0, area(rest) / SQ_M_PER_HA - hectares),
    sizes: worth.map((p) => area(p) / SQ_M_PER_HA).sort((a, b) => b - a),
    larger:
      main && larger.length < worth.length
        ? { geometry: toLngLat(main), hectares: area(main) / SQ_M_PER_HA, parts: larger.length }
        : undefined,
  }
}

/** The mapped shapes of the instruments and layers an answer falls short on (`Answer.closed`). */
export async function readClosed(ids: readonly string[], footprint: Shape, fetch: Fetch, signal: AbortSignal) {
  if (ids.includes(PUBLISHED)) {
    const blocks = (await readTheirBlocks(footprint, fetch, signal)).filter(
      (b) => area(b.overlap) / SQ_M_PER_HA >= LEAST_OVERLAP_HA && !isUnsoldBcts(b),
    )
    if (!blocks.length) throw Error('The map no longer shows another company’s block here. Check the block again.')
    return blocks.map((b) => toLngLat(b.shape))
  }
  for (const [id, read] of [
    [RESERVES, readReserves],
    [DEFERRALS, readDeferralShapes],
    [RAREST, readRarestShapes],
  ] as const)
    if (ids.includes(id)) {
      const shapes = await read(footprint, fetch, signal)
      if (!shapes.length) throw Error('The map no longer shows that ground on the block. Check the block again.')
      return shapes
    }
  const layers = new Map<string, GroundLayer>()
  for (const id of ids) {
    const layer = groundLayer(groundInstrument(id)?.layer ?? id)
    if (!layer) throw Error('That ground cannot be read.')
    layers.set(layer.id, layer)
  }
  const shapes: Shape[] = []
  for (const layer of layers.values()) {
    const instruments = layer.context ? [] : layerInstruments(layer)
    const { rows, status } = await readGroundLayer({
      layer,
      instruments,
      footprint,
      fetch,
      signal,
      cap: MAX_GROUND_FEATURES,
    })
    if (status !== 'read') throw Error('Too much is mapped here to cut the block safely. Reshape it by hand.')
    const own = layer.context
      ? rows
      : [...shareRows(instruments, rows)].flatMap(([id, held]) => (ids.includes(id) ? held : []))
    shapes.push(...own.map((r) => r.geometry as Shape))
  }
  if (!shapes.length) throw Error('The map no longer shows that ground on the block. Check the block again.')
  return shapes
}

export interface CutMade {
  parts: ProjectParts
  shapeId: string
  /** The schedule's own entry before the cut, so it can be put back. */
  before?: ScheduleEntry
}
/**
 * The cut saved as a version of the block, used in one schedule. Other schedules keep the version they
 * had. The block's road comes along, since its line is the same. The other checks measured the old boundary.
 */
export function withCut(parts: ProjectParts, blockId: string, scheduleId: string, cut: Shape, name: string): CutMade {
  const old = selection(parts.plan, blockId, scheduleId)!
  const before = old.schedule.entries[blockId]
  const taken = new Set(old.block.shapes.map((s) => s.name))
  let title = name
  for (let n = 2; taken.has(title); n++) title = `${name} (${n})`
  const { plan: added, id: shapeId } = addShape(parts.plan, blockId, title, cut)
  const plan = setEntry(added, scheduleId, blockId, {
    ...(before ?? entryOf(parts.plan, scheduleId, blockId)),
    shape: shapeId,
  })
  const { pick } = selection(plan, blockId, scheduleId)!
  const road = parts.rows.find((n) => n.tool === 'road-design' && samePick(n.pick, old.pick))
  return { parts: { ...parts, plan, rows: road ? [{ ...road, pick }, ...parts.rows] : parts.rows }, shapeId, before }
}
/** Schedules that take this block from `scheduleId`, so a cut there reaches them too. */
export function alsoCut(plan: Plan, blockId: string, scheduleId: string): string[] {
  const reached = (id: string): boolean => {
    const schedule = plan.schedules.find((s) => s.id === id)
    const from = schedule?.follows?.schedule
    return !!from && !schedule.entries[blockId] && (from === scheduleId || reached(from))
  }
  return plan.schedules.filter((s) => reached(s.id)).map((s) => s.name)
}
/** Metres of a road in the ground a cut takes out. */
export function roadTakenOut(road: GeoJSON.LineString | GeoJSON.MultiLineString, footprint: Shape, cut: Shape) {
  const inside = (shape: Shape) => linesNearFootprint(shape, 0, [road]).insideM
  return Math.max(0, inside(footprint) - inside(cut))
}
/** Puts the schedule back on the version it had, and drops the cut one unless another schedule uses it. */
export function withoutCut(parts: ProjectParts, blockId: string, scheduleId: string, made: Omit<CutMade, 'parts'>) {
  const old = selection(parts.plan, blockId, scheduleId)!
  const back = setEntry(parts.plan, scheduleId, blockId, made.before)
  if (back.schedules.some((s) => s.entries[blockId]?.shape === made.shapeId)) return { ...parts, plan: back }
  return {
    ...parts,
    plan: removeShape(back, blockId, made.shapeId),
    rows: parts.rows.filter((n) => old.shape.id !== made.shapeId || !samePick(n.pick, old.pick)),
  }
}
