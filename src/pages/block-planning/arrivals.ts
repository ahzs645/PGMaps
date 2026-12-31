/**
 * Boundaries sent to the plan by another tool (the cutblock editor, the sale map). A boundary that
 * was opened from this plan returns as a revision of its own block, under any name. Pure.
 */
import type { Position } from 'geojson'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { addShape, setEntry } from './edits'
import { importBlocks } from './imports'
import { parseShape, requestedEntry, type Block, type Plan, type Shape } from './plan'

export interface Candidate {
  name: string
  source: string
  geometry: Shape
  area: number
  /** Drawn or reshaped in the cutblock editor, so one source can have several boundaries. */
  editor: boolean
  /** The timber sale licence it was read from. */
  sale?: string
  /** The plan block it was opened from. */
  plan?: { project: string; block: string }
}

export function parseCandidate(value: unknown): Candidate {
  if (
    !value ||
    typeof value !== 'object' ||
    !('name' in value) ||
    !('source' in value) ||
    !('geometry' in value) ||
    typeof value.name !== 'string' ||
    typeof value.source !== 'string'
  )
    throw Error('Missing block details.')
  const geometry = parseShape(value.geometry, 'Block boundary')
  const area = blockAreaHa(geometry)
  if (!(area > 0)) throw Error('The block boundary has no measurable area.')
  const from = 'plan' in value ? (value.plan as Record<string, unknown> | undefined) : undefined
  return {
    name: value.name,
    source: value.source,
    geometry,
    area,
    editor: 'editor' in value && value.editor === true,
    ...('sale' in value && typeof value.sale === 'string' && value.sale.trim() ? { sale: value.sale.trim() } : {}),
    ...(typeof from?.project === 'string' && typeof from.block === 'string'
      ? { plan: { project: from.project, block: from.block } }
      : {}),
  }
}

export type Placement = { kind: 'new' } | { kind: 'held' | 'revision'; block: Block }

const corners = (g: Shape): Position[][] => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat())
/** The same boundary, allowing the centimetre a trip through another projection can move a corner. */
function sameBoundary(a: Shape, b: Shape) {
  if (shapeSignature(a) === shapeSignature(b)) return true
  const [p, q] = [corners(a), corners(b)]
  return (
    p.length === q.length &&
    p.every(
      (ring, i) =>
        ring.length === q[i].length &&
        ring.every(([x, y], k) => Math.abs(x - q[i][k][0]) < 1e-7 && Math.abs(y - q[i][k][1]) < 1e-7),
    )
  )
}

/** Where a boundary belongs: a block already holding it, another boundary of a block, or a new block. */
export function placementOf(plan: Plan, candidate: Candidate, projectId: string): Placement {
  const holds = (b: Block) => b.shapes.some((s) => sameBoundary(s.geometry, candidate.geometry))
  const opened =
    candidate.plan?.project === projectId ? plan.blocks.find((b) => b.id === candidate.plan?.block) : undefined
  if (opened) return { kind: holds(opened) ? 'held' : 'revision', block: opened }
  const same = plan.blocks.find(holds)
  if (same) return { kind: 'held', block: same }
  const source = plan.blocks.find((b) => b.source === candidate.source)
  return source ? { kind: candidate.editor ? 'revision' : 'held', block: source } : { kind: 'new' }
}

/** Keep the block's earlier boundaries and use this one in the schedule under review. */
export function reviseBlock(plan: Plan, block: Block, geometry: Shape): Plan {
  const schedule = plan.reviewSchedule
  const entry = requestedEntry(plan, schedule, block.id)
  const version = addShape(plan, block.id, 'Revision ' + block.shapes.length, geometry)
  return setEntry(version.plan, schedule, block.id, { ...entry, shape: version.id })
}

export const addBlockFrom = (plan: Plan, { name, geometry, source, sale }: Candidate, year: number) =>
  importBlocks(
    plan,
    { type: 'Feature', properties: { name, year, ...(sale ? { TIMBER_SALE: sale } : {}) }, geometry },
    source,
  )

/** Add several boundaries at once: new blocks in `year`, the rest as revisions of their own block. */
export function addCandidates(plan: Plan, candidates: readonly Candidate[], projectId: string, year: number) {
  const count = { new: 0, revision: 0, held: 0 }
  const ids: string[] = []
  let next = plan
  for (const candidate of candidates) {
    const place = placementOf(next, candidate, projectId)
    count[place.kind]++
    if (place.kind === 'new') {
      const made = addBlockFrom(next, candidate, year)
      next = made.plan
      ids.push(made.added[0])
    } else {
      if (place.kind === 'revision') next = reviseBlock(next, place.block, candidate.geometry)
      ids.push(place.block.id)
    }
  }
  return { plan: next, ids, count }
}
