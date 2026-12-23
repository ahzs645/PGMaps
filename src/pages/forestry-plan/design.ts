/**
 * Work that starts in another tool and joins the plan: a designed road, the blocks drawn beside it,
 * or both. The person chooses what to add and which block the road serves. A road with no block yet
 * waits in the project. DOM- and network-free.
 */
import type { Position } from 'geojson'
import type { PlanDesign } from '@/components/forestry/PlanLink'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { readRoadCost, readRoadWidth, roadCostText, validRoadLine, type PlanRoad } from '@/lib/forestry/planRoad'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { distanceM, distanceToPolygonsM, lineLengthM, polygonParts } from '../block-planning/crossings/geometry'
import { importBlocks } from '../block-planning/imports'
import { parseShape, type Plan } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { keepNote, sameRoad, selection, withRoad, withoutRoad, type PickedBlock } from './selection'

const words = (value: unknown, most = 200) =>
  typeof value === 'string' && value.trim() && value.length <= most ? value.trim() : null

/** Read a design from the navigation entry. Nothing in it is trusted before this. */
export function parseDesign(value: unknown): PlanDesign | null {
  if (!value || typeof value !== 'object') return null
  const { source, road, blocks } = value as Record<string, unknown>
  const from = words(source)
  if (!from || !Array.isArray(blocks)) return null
  try {
    const parsed: PlanDesign = {
      source: from,
      blocks: blocks.map((b, i) => {
        const name = words((b as { name?: unknown })?.name)
        const geometry = parseShape((b as { geometry?: unknown })?.geometry, 'Block ' + (i + 1))
        if (!name || !(blockAreaHa(geometry) > 0)) throw Error('Unreadable block.')
        return { name, geometry }
      }),
    }
    if (road !== undefined) {
      const { name, project, geometry } = road as Record<string, unknown>
      const label = words(name)
      const home = words(project)
      if (!label || !home || !validRoadLine(geometry)) return null
      parsed.road = {
        name: label,
        project: home,
        geometry,
        ...readRoadWidth(road as Record<string, unknown>),
        ...readRoadCost(road as Record<string, unknown>),
      }
    }
    return parsed.road || parsed.blocks.length ? parsed : null
  } catch {
    return null
  }
}

/** The plan block that already has exactly this boundary. */
export const heldBlock = (plan: Plan, geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon) => {
  const signature = shapeSignature(geometry)
  return plan.blocks.find((b) => b.shapes.some((s) => shapeSignature(s.geometry) === signature))
}

const metres = (n: number) => Math.round(n).toLocaleString('en-CA') + ' m'

/** How a road meets a boundary: metres inside, and the gap left when it never enters. */
export function roadReach(road: PlanRoad, block: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
  const polygons = polygonParts(block)
  let inside = 0
  let gap = Infinity
  const line = road.geometry.coordinates
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const length = distanceM(a, b)
    // Five-metre steps: a planning measure, well inside the accuracy of a paper boundary.
    const steps = Math.min(2000, Math.max(1, Math.ceil(length / 5)))
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps
      const p: Position = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
      const d = distanceToPolygonsM(p, polygons)
      if (d === 0) inside += length / steps
      gap = Math.min(gap, d)
    }
  }
  return { length: lineLengthM(line), inside, gap: inside > 0 ? 0 : gap }
}

export function reachText(road: PlanRoad, block: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
  const { inside, gap } = roadReach(road, block)
  if (inside > 0) return metres(inside) + ' of it inside the block'
  return gap < 1 ? 'meets the block boundary' : 'stops ' + metres(gap) + ' short of the block'
}

export const roadSummary = (road: PlanRoad, block?: GeoJSON.Polygon | GeoJSON.MultiPolygon) =>
  `Road project ${road.project} · route ${road.name} · ${metres(lineLengthM(road.geometry.coordinates))}` +
  (block ? ', ' + reachText(road, block) : '') +
  (road.width ? ` · ${road.width} m wide` : '') +
  (road.cost ? ' · ' + roadCostText(road.cost) : '') +
  ' · screening only'

/** Save a project road on one scheduled block, as the road designer would for a trip that began here. */
export function giveRoad(parts: ProjectParts, road: PlanRoad, pick: PickedBlock, date: string): ProjectParts {
  const chosen = selection(parts.plan, pick.blockId, pick.scheduleId)
  if (!chosen?.active || chosen.pick.revision !== pick.revision)
    throw Error('Choose a block with a harvest year in this schedule first.')
  return {
    ...parts,
    roads: withoutRoad(parts.roads, road),
    rows: keepNote(parts.rows, {
      pick,
      tool: 'road-design',
      date,
      road,
      summary: roadSummary(road, chosen.active.geometry),
    }),
    pick,
  }
}

/** State how wide a road is, wherever the project keeps it. The net area made at another width goes. */
export function setRoadWidth(parts: ProjectParts, road: PlanRoad, width: number, date: string): ProjectParts {
  const next: PlanRoad = {
    name: road.name,
    project: road.project,
    geometry: road.geometry,
    width,
    widthFrom: 'entered',
    ...(road.cost ? { cost: road.cost } : {}),
  }
  let rows = parts.rows
  for (const n of parts.rows)
    if (n.tool === 'road-design' && n.road && sameRoad(n.road, road)) {
      const held = selection(parts.plan, n.pick.blockId, n.pick.scheduleId)
      const current = held?.pick.revision === n.pick.revision ? held.shape.geometry : undefined
      rows = keepNote(rows, { ...n, date, road: next, summary: current ? roadSummary(next, current) : n.summary })
    }
  return { ...parts, rows, roads: parts.roads.map((r) => (sameRoad(r, road) ? next : r)) }
}

export interface DesignChoice {
  /** Indexes of the design's blocks to add. */
  blocks: number[]
  /** Harvest year for the added blocks, in the schedule under review. */
  year: number
  /** Whether to keep the road, and the block it serves: one in the plan, one being added, or none yet. */
  road: { keep: boolean; serves: { plan: string } | { added: number } | null }
}

export function joinDesign(parts: ProjectParts, design: PlanDesign, choice: DesignChoice, date: string): ProjectParts {
  let plan = parts.plan
  const ids = new Map<number, string>()
  for (const i of choice.blocks) {
    const block = design.blocks[i]
    const held = heldBlock(plan, block.geometry)
    if (held) {
      ids.set(i, held.id)
      continue
    }
    const made = importBlocks(
      plan,
      { type: 'Feature', properties: { name: block.name, year: choice.year }, geometry: block.geometry },
      design.source,
    )
    plan = made.plan
    ids.set(i, made.added[0])
  }
  const { keep, serves } = choice.road
  const blockId = !serves ? undefined : 'plan' in serves ? serves.plan : ids.get(serves.added)
  const target = blockId ? selection(plan, blockId, plan.reviewSchedule) : null
  const first = ids.size ? selection(plan, [...ids.values()][0], plan.reviewSchedule) : null
  const next: ProjectParts = { ...parts, plan, pick: target?.pick ?? first?.pick ?? parts.pick }
  if (!keep || !design.road) return next
  return target?.active
    ? giveRoad(next, design.road, target.pick, date)
    : { ...next, roads: withRoad(next.roads, design.road) }
}
