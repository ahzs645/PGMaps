import { hashKey, shapeSignature } from '@/lib/geo/shapeSignature'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import type { PlanBlock } from '@/components/forestry/PlanBlockOffer'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import { boardCheckKey } from '../block-planning/records'
import { entryOf, shapeOf, scheduleHarvests } from '../block-planning/fieldPlan'
import type { Plan } from '../block-planning/plan'

/** Each check's id is its route under /dev/forestry. Listed in the order a block is usually worked. */
export const checks = {
  'road-design': ['Road design', 'Plan access to this boundary in a separate project.'],
  'standards-unit-builder': ['Net area', 'Split the block into road access and productive ground.'],
  'timber-volume': ['Timber volume', 'Estimate standing volume and check inventory coverage.'],
  'thlb-impact': ['THLB impact', 'Estimate the harvestable part, or intersect with your own THLB file.'],
  eca: ['Watershed ECA', 'Check clearing in an overlapping basin at harvest.'],
  'fuel-types': ['Fuel types', 'List fire behaviour fuel types inside the boundary.'],
  'visual-quality': ['Visual quality', 'Check visibility from a road or viewpoint.'],
} as const
export type Check = keyof typeof checks
export const checkIds = Object.keys(checks) as Check[]

export interface PickedBlock {
  blockId: string
  scheduleId: string
  revision: string
}

/** Reuse the planner's effective entry, including inherited years and withheld treatments. */
export function selection(plan: Plan, blockId: string, scheduleId: string) {
  const block = plan.blocks.find((b) => b.id === blockId)
  const schedule = plan.schedules.find((s) => s.id === scheduleId)
  if (!block || !schedule) return null
  const entry = entryOf(plan, scheduleId, blockId)
  const shape = shapeOf(block, entry)
  const geometry = shape.geometry
  const hectares = blockAreaHa(geometry)
  const revision = JSON.stringify([
    block.name,
    schedule.name,
    shape.id,
    shape.name,
    entry.year,
    shapeSignature(geometry),
  ])
  const pick = { blockId, scheduleId, revision }
  const active: PlanBlock | null =
    entry.year !== null && hectares > 0
      ? {
          blockId,
          scheduleId,
          shapeId: shape.id,
          shape: shape.name,
          name: block.name,
          schedule: schedule.name,
          year: entry.year,
          geometry,
          hectares,
        }
      : null
  return { pick, active, block, schedule, shape, hectares, year: entry.year }
}

export function resolvePick(plan: Plan | null, pick?: PickedBlock) {
  if (!plan || !pick) return null
  const selected = selection(plan, pick.blockId, pick.scheduleId)
  return selected?.pick.revision === pick.revision ? selected : null
}

/** Compare by the exact chosen entry, never by a reused block ID alone. */
export const samePick = (a: PickedBlock, b: PickedBlock) =>
  a.blockId === b.blockId && a.scheduleId === b.scheduleId && a.revision === b.revision

// An impact comparison also depends on neighbouring harvests, the baseline and reporting boundary.
export function impactRevision(plan: Plan, scheduleId: string) {
  const harvests = scheduleHarvests(plan, scheduleId).map(({ block, shape, year }) => [
    block.id,
    year,
    shapeSignature(shape.geometry),
  ])
  return hashKey(JSON.stringify([boardCheckKey(plan), plan.area.startYear, harvests]))
}

/** These read the block's saved road too, so a changed road makes their result out of date. */
export const usesRoad = (tool: Note['tool']) => tool === 'visual-quality' || tool === 'standards-unit-builder'

export type Note = {
  pick: PickedBlock
  summary: string
  date: string
  road?: PlanRoad
  routeRevision?: string
  /** Worked out from the block's facts as the page opens. Never stored. */
  auto?: true
} & ({ tool: Check } | { tool: 'impact'; landscape: string })
export function roadFor(rows: Note[], pick: PickedBlock) {
  return rows.find((n) => n.tool === 'road-design' && samePick(n.pick, pick))?.road
}
export function roadRevision(road?: PlanRoad) {
  return road && shapeSignature(road.geometry)
}
/** The part of the road a check depends on. Only the net area changes with the road's width. */
export function routeRevisionFor(tool: Note['tool'], road?: PlanRoad) {
  return road && roadRevision(road) + (tool === 'standards-unit-builder' && road.width ? ':' + road.width : '')
}
export function currentNotes(rows: Note[], plan: Plan, pick: PickedBlock) {
  return rows.filter((n) => {
    if (!samePick(n.pick, pick)) return false
    if (n.tool === 'impact') return n.landscape === impactRevision(plan, pick.scheduleId)
    if (usesRoad(n.tool)) return n.routeRevision === routeRevisionFor(n.tool, roadFor(rows, pick))
    return true
  })
}
/** The road each block uses in a schedule, for the blocks that have one. */
export function roadsKept(plan: Plan, rows: Note[], scheduleId: string): Map<string, PlanRoad> {
  return new Map(
    plan.blocks.flatMap((b) => {
      const { pick } = selection(plan, b.id, scheduleId)!
      const road = roadFor(currentNotes(rows, plan, pick), pick)
      return road ? [[b.id, road] as const] : []
    }),
  )
}
export function withoutNote(previous: Note[], target: Note) {
  return previous.filter(
    (n) =>
      !samePick(n.pick, target.pick) ||
      (n.tool !== target.tool && !(target.tool === 'road-design' && usesRoad(n.tool) && n.routeRevision)),
  )
}
export function keepNote(previous: Note[], next: Note) {
  const before = roadFor(previous, next.pick)
  const roadChanged = (tool: Note['tool']) =>
    next.tool === 'road-design' &&
    usesRoad(tool) &&
    routeRevisionFor(tool, before) !== routeRevisionFor(tool, next.road)
  return [
    next,
    ...previous.filter((n) => !samePick(n.pick, next.pick) || (n.tool !== next.tool && !roadChanged(n.tool))),
  ]
}

/** What a tool's route needs to reopen this block: the tool reads the plan again before using it. */
export type CheckRequest = {
  projectId: string
  pick: PickedBlock
  tool: Check
  routeRevision?: string
  /** The press that opened the tool already said what to do there, so it is not asked again. */
  start?: true
}
export function checkRequest(projectId: string, rows: Note[], pick: PickedBlock, tool: Check): CheckRequest {
  return {
    projectId,
    pick,
    tool,
    ...(usesRoad(tool) ? { routeRevision: routeRevisionFor(tool, roadFor(rows, pick)) } : {}),
  }
}

/** The block last chosen, or the first block under the schedule being reviewed. */
export function workingSelection(plan: Plan, pick?: PickedBlock) {
  return resolvePick(plan, pick) ?? (plan.blocks[0] ? selection(plan, plan.blocks[0].id, plan.reviewSchedule) : null)
}

export const sameRoad = (a: PlanRoad, b: PlanRoad) => a.name === b.name && a.project === b.project
/** Roads the project holds: those kept without a block first, then the routes saved on any block. */
export function projectRoads(roads: PlanRoad[], rows: Note[]): PlanRoad[] {
  const all: PlanRoad[] = []
  for (const road of [...roads, ...rows.flatMap((n) => n.road ?? [])])
    if (!all.some((r) => sameRoad(r, road))) all.push(road)
  return all
}
export const withRoad = (roads: PlanRoad[], road: PlanRoad) => [road, ...roads.filter((r) => !sameRoad(r, road))]
export const withoutRoad = (roads: PlanRoad[], road: PlanRoad) => roads.filter((r) => !sameRoad(r, road))

// Group current observations only. Missing results are unknown, including for an uncut alternative.
export function compareChecks(plan: Plan, blockId: string, rows: Note[]) {
  return plan.schedules.map(({ id, name }) => {
    const selected = selection(plan, blockId, id)!
    const snapshots = currentNotes(rows, plan, selected.pick)
    const cut = selected.active
    return {
      id,
      name,
      scope: cut ? [cut.year, cut.shape, cut.hectares.toFixed(2) + ' ha gross'].join(' · ') : 'No effective cut',
      observations: snapshots.map((note) =>
        [
          note.tool === 'impact' ? 'Block impact' : checks[note.tool][0],
          note.summary,
          (note.auto ? 'worked out ' : '') + note.date,
        ].join(' · '),
      ),
    }
  })
}
export function checksText(block: string, source: string, comparison: ReturnType<typeof compareChecks>) {
  return (
    [
      'PGMaps · ' + block,
      source,
      'Screening results by schedule. Each result reflects the inputs and date shown. Verify source data before use.',
      ...comparison.map(({ name, scope, observations }) =>
        ['\n' + name + ' · ' + scope, ...(observations.length ? observations : ['No saved checks'])].join('\n'),
      ),
    ]
      .filter(Boolean)
      .join('\n') + '\n'
  )
}
