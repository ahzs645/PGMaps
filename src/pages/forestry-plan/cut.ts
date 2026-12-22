/**
 * Takes ground that is closed to harvest out of a block. The project keeps no shapes of the orders it
 * read, so they are read again, taken away from the block, and the rest is offered as a new version of
 * it. The version it had stays in the plan.
 *
 * DOM-free. `fetch` is passed in.
 */
import type { Geometry } from 'jsts/org/locationtech/jts/geom'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import {
  area,
  manyUnion,
  polygonal,
  robust,
  SQ_M_PER_HA,
  toAlbers,
  toLngLat,
  type Shape,
} from '@/lib/geo/albersOverlay'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { groundInstrument, groundLayer, type GroundLayer } from '@/lib/legal/groundInstruments'
import { layerInstruments, readGroundLayer, shareRows } from '@/lib/legal/groundLayerRead'
import { MAX_GROUND_FEATURES } from '@/lib/legal/ground/groundRecord'
import { addShape, removeShape, setEntry } from '../block-planning/edits'
import { entryOf } from '../block-planning/fieldPlan'
import type { ScheduleEntry } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { samePick, selection } from './selection'

/** A part smaller than this is not worth a harvest of its own, so it is left out too. */
export const LEAST_PART_HA = 0.5

export interface Cut {
  /** What is left of the block, or null when nothing worth harvesting is. */
  geometry: Shape | null
  hectares: number
  parts: number
  /** Closed ground taken out. */
  closedHa: number
  /** Leftover parts under `LEAST_PART_HA`, taken out as well. */
  smallHa: number
}

export function takeOut(footprint: Shape, closed: readonly Shape[]): Cut {
  const block = toAlbers(footprint)
  const away = manyUnion(closed.map((g) => toAlbers(g)))
  const rest = away ? robust((a, b) => OverlayOp.difference(a, b) as Geometry, block, away) : block
  const pieces = polygonal(rest)
  const parts: Geometry[] = []
  for (let i = 0; i < pieces.getNumGeometries(); i++) parts.push(pieces.getGeometryN(i))
  const worth = parts.filter((p) => area(p) / SQ_M_PER_HA >= LEAST_PART_HA)
  const left = manyUnion(worth)
  const hectares = area(left) / SQ_M_PER_HA
  return {
    geometry: left && toLngLat(left),
    hectares,
    parts: worth.length,
    closedHa: (area(block) - area(rest)) / SQ_M_PER_HA,
    smallHa: Math.max(0, area(rest) / SQ_M_PER_HA - hectares),
  }
}

/** The mapped shapes of the instruments and layers an answer falls short on (`Answer.closed`). */
export async function readClosed(ids: readonly string[], footprint: Shape, fetch: Fetch, signal: AbortSignal) {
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
/** Puts the schedule back on the version it had, and drops the cut one. */
export function withoutCut(parts: ProjectParts, blockId: string, scheduleId: string, made: Omit<CutMade, 'parts'>) {
  const old = selection(parts.plan, blockId, scheduleId)!
  return {
    ...parts,
    plan: removeShape(setEntry(parts.plan, scheduleId, blockId, made.before), blockId, made.shapeId),
    rows: parts.rows.filter((n) => old.shape.id !== made.shapeId || !samePick(n.pick, old.pick)),
  }
}
