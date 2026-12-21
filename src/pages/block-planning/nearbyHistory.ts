/** A local screen around a scheduled shape. No reporting boundary or district is inferred. */
import { hashKey, shapeSignature } from '@/lib/geo/shapeSignature'
import { replaceBaseline, setArea } from './edits'
import { entryOf, shapeOf, parseShape, type BaselineNeighbourhood, type Disturbance, type Plan } from './plan'
import { strictlyExtends, type BaselineRead, type BaselineSource } from './baselineImport'

export const historyOptions = {
  both: 'Cutblocks and fires',
  cutblocks: 'Cutblocks only',
  fires: 'Historical fires only',
}

export function nearbyTarget(plan: Plan, blockId: string | null, scheduleId: string) {
  const block = plan.blocks.find((b) => b.id === blockId)
  if (!block || plan.area.unit) return
  const entry = entryOf(plan, scheduleId, block.id)
  if (entry.year === null) return
  const shape = shapeOf(block, entry)
  const label = block.name + ' · ' + shape.name
  const key = JSON.stringify([
    block.id,
    scheduleId,
    shape.id,
    label,
    entry.year,
    plan.area.startYear,
    shapeSignature(shape.geometry),
  ])
  return { label, key, geometry: shape.geometry, first: plan.area.startYear }
}
export type NearbyTarget = NonNullable<ReturnType<typeof nearbyTarget>>

type Row = Omit<Disturbance, 'id'>

// Include the original schedule and shape in the revision. An external file edit,
// a change of scope, or changing a local row in the planner disables expansion.
function clipRevision(row: Row, target: NearbyTarget, marginMetres: number) {
  return hashKey(
    JSON.stringify([
      target.key,
      marginMetres,
      row.dataBcId,
      row.name,
      row.kind,
      row.year,
      row.yearBasis,
      row.source,
      shapeSignature(row.geometry),
    ]),
  )
}

function canExtend(old: Row, fresh: Row, target: NearbyTarget, marginMetres: number) {
  const clip = old.localClip
  return (
    clip &&
    clip.marginMetres < marginMetres &&
    old.yearBasis === 'source-attribute' &&
    fresh.yearBasis === old.yearBasis &&
    old.year === fresh.year &&
    old.kind === fresh.kind &&
    old.name === fresh.name &&
    clip.revision === clipRevision(old, target, clip.marginMetres) &&
    strictlyExtends(old.geometry, fresh.geometry)
  )
}

// Distinguish exact repeats, unambiguous extensions of our own clipping,
// and conflicts with the planner’s existing evidence.
export function nearbyPreview(plan: Plan, target: NearbyTarget, mode: keyof typeof historyOptions, read: BaselineRead) {
  const sources: BaselineSource[] = mode === 'both' ? ['cutblocks', 'fires'] : [mode]
  const throughYear = Math.min(target.first, Number(read.readOn.slice(0, 4)))
  const geometryKey = (row: Row) => [row.year, row.kind, shapeSignature(row.geometry)].join(':')
  const seen = new Set(plan.baseline.map(geometryKey))
  const byRecord = new Map<string, Disturbance | null>()
  for (const row of plan.baseline) {
    const id = row.dataBcId
    if (id) byRecord.set(id, byRecord.has(id) ? null : row)
  }
  const rows: Row[] = []
  const expansions = new Map<string, Row>()
  const conflicts: string[] = []
  let duplicates = 0
  let omitted = sources.reduce((n, source) => n + read.counts[source].noYear, 0)
  // readBaseline already collapses neighbouring search boxes by source ID.
  for (const row of read.disturbances) {
    if (row.year < read.fromYear || row.year > throughYear) {
      omitted++
      continue
    }
    const key = geometryKey(row)
    const id = row.dataBcId
    const prior = id ? byRecord.get(id) : undefined
    const identical = prior && geometryKey(prior) === key
    const expand = prior && !seen.has(key) && canExtend(prior, row, target, read.marginMetres)
    if (!expand && (prior !== undefined || seen.has(key))) {
      if (prior !== undefined && !identical) conflicts.push(row.name)
      duplicates++
      continue
    }
    parseShape(row.geometry, row.name)
    if (row.name.length > 200 || (id?.length ?? 0) > 256)
      throw Error('A source record exceeds the plan’s name or ID length.')
    const fresh: Row = {
      ...row,
      source:
        `${row.source ?? 'DataBC'} · Local read within ${read.marginMetres / 1000} km of ${target.label} (${read.fromYear}–${throughYear})`.slice(
          0,
          2000,
        ),
    }
    if (id) {
      fresh.localClip = { marginMetres: read.marginMetres, revision: clipRevision(fresh, target, read.marginMetres) }
      byRecord.set(id, null)
    }
    seen.add(key)
    if (prior && expand) expansions.set(prior.id, fresh)
    else rows.push(fresh)
  }
  const record: BaselineNeighbourhood = {
    label: target.label,
    sources: mode,
    readOn: read.readOn,
    fromYear: read.fromYear,
    throughYear,
    marginMetres: read.marginMetres,
    added: rows.length,
    expanded: expansions.size,
    duplicates,
    conflicts: conflicts.length,
    omitted,
  }
  return { rows, expansions, record, conflicts, key: target.key, sources, counts: read.counts, original: plan.baseline }
}

/** Keep the same baseline the reviewer saw, or refuse the stale preview. */
export function addNearbyHistory(
  plan: Plan,
  blockId: string | null,
  scheduleId: string,
  preview: ReturnType<typeof nearbyPreview>,
) {
  if (
    plan.baseline !== preview.original ||
    nearbyTarget(plan, blockId, scheduleId)?.key !== preview.key ||
    plan.baseline.length + preview.rows.length > 50_000
  )
    return plan
  const next =
    preview.rows.length || preview.expansions.size
      ? replaceBaseline(plan, () => false, preview.rows, preview.expansions)
      : plan
  return setArea(next, { nearbyRead: preview.record })
}

export function conflictWarning(count: number) {
  return `${count} matching ${count === 1 ? 'record has' : 'records have'} a different boundary, type or year. The saved version takes precedence. Earlier clipping can leave gaps in this search area.`
}

export function nearbyHistorySummary(plan: Pick<Plan, 'area' | 'baseline'>) {
  const read = plan.area.nearbyRead
  if (!read) return
  return [
    'Last local DataBC read on ' + read.readOn,
    read.label,
    `${historyOptions[read.sources]} · ${read.fromYear}–${read.throughYear} within ${read.marginMetres / 1000} km`,
    `${read.added} added, ${read.expanded ?? 0} expanded, ${read.duplicates} already present, ${read.omitted} outside the dates or undated. Patches may continue beyond the search area. Check reporting-unit coverage separately.`,
    ...(read.conflicts ? [conflictWarning(read.conflicts)] : []),
  ].join(' · ')
}
