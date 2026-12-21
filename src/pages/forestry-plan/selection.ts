import { hashKey, shapeSignature } from '@/lib/geo/shapeSignature'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import type { PlanBlock, PlanRoad } from '@/components/forestry/PlanBlockOffer'
import { boardCheckKey } from '../block-planning/records'
import { entryOf, shapeOf, scheduleHarvests } from '../block-planning/fieldPlan'
import type { Plan } from '../block-planning/plan'

export const checks = {
  'timber-volume': ['Timber volume', 'Estimate standing volume and check inventory coverage.'],
  eca: ['Watershed ECA', 'Check clearing in an overlapping basin at harvest.'],
  'thlb-impact': ['THLB impact', 'Intersect with your harvestable land base layer.'],
  'road-design': ['Road design', 'Plan access to this boundary in a separate project.'],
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

export type Note = { pick: PickedBlock; summary: string; date: string; road?: PlanRoad; routeRevision?: string } & (
  | { tool: Check }
  | { tool: 'impact'; landscape: string }
)
export function roadFor(rows: Note[], pick: PickedBlock) {
  return rows.find((n) => n.tool === 'road-design' && samePick(n.pick, pick))?.road
}
export function roadRevision(road?: PlanRoad) {
  return road && shapeSignature(road.geometry)
}
export function currentNotes(rows: Note[], plan: Plan, pick: PickedBlock) {
  return rows.filter((n) => {
    if (!samePick(n.pick, pick)) return false
    if (n.tool === 'impact') return n.landscape === impactRevision(plan, pick.scheduleId)
    if (n.tool === 'visual-quality') return n.routeRevision === roadRevision(roadFor(rows, pick))
    return true
  })
}
export function withoutNote(previous: Note[], target: Note) {
  return previous.filter(
    (n) =>
      !samePick(n.pick, target.pick) ||
      (n.tool !== target.tool && !(target.tool === 'road-design' && n.tool === 'visual-quality' && n.routeRevision)),
  )
}
export function keepNote(previous: Note[], next: Note) {
  const roadChanged =
    next.tool === 'road-design' && roadRevision(roadFor(previous, next.pick)) !== roadRevision(next.road)
  return [
    next,
    ...previous.filter(
      (n) => !samePick(n.pick, next.pick) || (n.tool !== next.tool && !(roadChanged && n.tool === 'visual-quality')),
    ),
  ]
}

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
        [note.tool === 'impact' ? 'Block impact' : checks[note.tool][0], note.summary, note.date].join(' · '),
      ),
    }
  })
}
export function checksText(block: string, source: string, comparison: ReturnType<typeof compareChecks>) {
  return (
    [
      'PGMaps · ' + block,
      source,
      'Saved screening results by schedule. Each result reflects the inputs and date shown. Verify source data before use.',
      ...comparison.map(({ name, scope, observations }) =>
        ['\n' + name + ' · ' + scope, ...(observations.length ? observations : ['No saved checks'])].join('\n'),
      ),
    ]
      .filter(Boolean)
      .join('\n') + '\n'
  )
}
