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
  /** The first year anything on the far end of this link is cut, when that is before the block itself. */
  neededBy?: { year: number; for: string }
}
export interface Connection {
  /** In the order the road reaches them. */
  links: Link[]
  /** New road in all, and what it would be with every block built to on its own. */
  metres: number
  apart: number
  /** Blocks cut in this schedule with no way out known. */
  unknown: string[]
}

/** The access read for a block's present footprint. */
export function accessFor(plan: Plan, facts: readonly BlockFacts[], blockId: string, scheduleId: string) {
  const chosen = selection(plan, blockId, scheduleId)
  if (!chosen) return
  return factsFor(facts, blockId, shapeSignature(chosen.shape.geometry))?.access
}

export function connectBlocks(plan: Plan, scheduleId: string, facts: readonly BlockFacts[]): Connection {
  const unknown: string[] = []
  const blocks = plan.blocks.flatMap((b) => {
    const chosen = selection(plan, b.id, scheduleId)!
    if (!chosen.active || chosen.year === null) return []
    const access = accessFor(plan, facts, b.id, scheduleId)
    if (!access?.road) unknown.push(b.name)
    return [{ id: b.id, name: b.name, year: chosen.year, shape: toAlbers(chosen.shape.geometry), road: access?.road }]
  })
  const best = new Map<string, { metres: number; through?: (typeof blocks)[number] }>()
  for (const b of blocks) best.set(b.id, { metres: b.road?.metres ?? Infinity })
  const links: Link[] = []
  const waiting = new Set(blocks)
  while (waiting.size) {
    const next = [...waiting].reduce((a, b) => (best.get(b.id)!.metres < best.get(a.id)!.metres ? b : a))
    const { metres, through } = best.get(next.id)!
    // Nothing left has a way out, or a way through a block that has one.
    if (!Number.isFinite(metres)) break
    waiting.delete(next)
    const ends = through
      ? DistanceOp.nearestPoints(next.shape, through.shape).map(lngLatOf)
      : [next.road!.from, next.road!.at]
    links.push({
      blockId: next.id,
      name: next.name,
      year: next.year,
      ...(through ? { through: through.name } : { road: next.road }),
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
  const roads = blocks.filter((b) => b.road)
  return {
    links,
    metres: links.reduce((sum, l) => sum + l.metres, 0),
    apart: roads.reduce((sum, b) => sum + b.road!.metres, 0),
    unknown: unknown.filter((name) => !links.some((l) => l.name === name)),
  }
}
