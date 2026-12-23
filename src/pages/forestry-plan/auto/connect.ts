/**
 * How a plan's blocks could share the road in to them: which are reached from a mapped road, and
 * which through another block, for the least new road in all. Straight lines, so a start for the road
 * design and not a route.
 *
 * DOM- and network-free.
 */
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import { toAlbers } from '@/lib/geo/albersOverlay'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { shapeSignature } from '../../block-planning/records'
import type { Plan } from '../../block-planning/plan'
import { selection } from '../selection'
import { lineLengthM } from '../../block-planning/crossings/geometry'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import type { RoadTouch } from './access'
import { factsFor, type BlockFacts } from './facts'

type Point = [number, number]
const lngLatOf = ({ x, y }: { x: number; y: number }): Point => {
  const [lng, lat] = albersToLngLat(x, y)
  return [Number(lng.toFixed(5)), Number(lat.toFixed(5))]
}

export interface Link {
  blockId: string
  name: string
  year: number
  /** The block it is reached through. Absent when it is reached from a mapped road. */
  through?: string
  metres: number
  from: Point
  to: Point
  road?: RoadTouch
  /** The road designed or chosen for it, which takes the place of a straight line. */
  own?: { name: string; metres: number; line: Point[]; cost?: PlanRoad['cost'] }
  /** The first year anything on the far end of this link is cut, when that is before the block itself. */
  neededBy?: { year: number; for: string }
}
export interface Connection {
  /** In the order the road reaches them. */
  links: Link[]
  /** New road in all, and what it would be with every block built to on its own. */
  metres: number
  apart: number
  /** Road already designed for these blocks, in all. One that serves two blocks counts once. */
  designed: number
  /** Blocks cut in this schedule with no way out known. */
  unknown: string[]
}

/** What was read for a block's footprint in one schedule. */
export function groundFor(plan: Plan, facts: readonly BlockFacts[], blockId: string, scheduleId: string) {
  const chosen = selection(plan, blockId, scheduleId)
  return chosen && factsFor(facts, blockId, shapeSignature(chosen.shape.geometry))
}
/** The access read for a block's present footprint. */
export const accessFor = (...of: Parameters<typeof groundFor>) => groundFor(...of)?.access

export function connectBlocks(
  plan: Plan,
  scheduleId: string,
  facts: readonly BlockFacts[],
  /** The road each block already has, by block (`roadsKept`). */
  roads: ReadonlyMap<string, PlanRoad> = new Map(),
): Connection {
  const unknown: string[] = []
  const blocks = plan.blocks.flatMap((b) => {
    const chosen = selection(plan, b.id, scheduleId)!
    if (!chosen.active || chosen.year === null) return []
    const access = accessFor(plan, facts, b.id, scheduleId)
    const own = roads.get(b.id)
    if (!access?.road && !own) unknown.push(b.name)
    return [
      { id: b.id, name: b.name, year: chosen.year, shape: toAlbers(chosen.shape.geometry), road: access?.road, own },
    ]
  })
  const best = new Map<string, { metres: number; through?: (typeof blocks)[number] }>()
  for (const b of blocks) best.set(b.id, { metres: b.own ? 0 : (b.road?.metres ?? Infinity) })
  const links: Link[] = []
  const waiting = new Set(blocks)
  while (waiting.size) {
    const next = [...waiting].reduce((a, b) => (best.get(b.id)!.metres < best.get(a.id)!.metres ? b : a))
    const { metres, through } = best.get(next.id)!
    // Nothing left has a way out, or a way through a block that has one.
    if (!Number.isFinite(metres)) break
    waiting.delete(next)
    const line = next.own?.geometry.coordinates.map(([lng, lat]): Point => [lng, lat])
    const ends = line
      ? [line[0], line[line.length - 1]]
      : through
        ? DistanceOp.nearestPoints(next.shape, through.shape).map(lngLatOf)
        : [next.road!.from, next.road!.at]
    links.push({
      blockId: next.id,
      name: next.name,
      year: next.year,
      ...(line
        ? { own: { name: next.own!.name, metres: lineLengthM(line), line, cost: next.own!.cost }, road: next.road }
        : through
          ? { through: through.name }
          : { road: next.road }),
      metres: Math.round(metres),
      from: ends[0],
      to: ends[1],
    })
    for (const b of waiting) {
      const gap = DistanceOp.distance(b.shape, next.shape)
      if (gap < best.get(b.id)!.metres) best.set(b.id, { metres: gap, through: next })
    }
  }
  // From the far end back, so the earliest cut beyond a block reaches every link before it.
  const first = new Map<string, { year: number; for: string }>()
  for (const link of [...links].reverse()) {
    const beyond = first.get(link.name)
    if (beyond && beyond.year < link.year) link.neededBy = beyond
    const own = link.neededBy ?? { year: link.year, for: link.name }
    const kept = link.through && first.get(link.through)
    if (link.through && (!kept || own.year < kept.year)) first.set(link.through, own)
  }
  const straight = blocks.filter((b) => b.road && !b.own)
  const designed = new Map(links.flatMap(({ own }) => (own ? [[JSON.stringify(own.line), own.metres] as const] : [])))
  return {
    links,
    metres: links.reduce((sum, l) => sum + l.metres, 0),
    apart: straight.reduce((sum, b) => sum + b.road!.metres, 0),
    designed: [...designed.values()].reduce((sum, m) => sum + m, 0),
    unknown: unknown.filter((name) => !links.some((l) => l.name === name)),
  }
}
