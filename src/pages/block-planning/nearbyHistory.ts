/** A local screen around a scheduled shape. No reporting boundary or district is inferred. */
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { replaceBaseline, setArea } from './edits'
import { entryOf, shapeOf, parseShape, type BaselineNeighbourhood, type Disturbance, type Plan } from './plan'
import type { BaselineRead, BaselineSource } from './baselineImport'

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

// Match the source record even when its clipping or retrieval date changes.
// Keep identical footprints from a file or an older plan only once as well.
export function nearbyPreview(plan: Plan, target: NearbyTarget, mode: keyof typeof historyOptions, read: BaselineRead) {
  const sources: BaselineSource[] = mode === 'both' ? ['cutblocks', 'fires'] : [mode]
  const throughYear = Math.min(target.first, Number(read.readOn.slice(0, 4)))
  const seen = new Set<string>()
  const byRecord = new Map<string, string>()
  const conflicts: string[] = []
  const geometryKey = (row: Row) => [row.year, row.kind, shapeSignature(row.geometry)].join(':')
  function remember(row: Row) {
    const id = row.dataBcId
    const key = geometryKey(row)
    if (id) {
      const previous = byRecord.get(id)
      if (previous) return previous === key ? 'same' : 'different'
      byRecord.set(id, key)
    }
    const duplicate = seen.has(key)
    seen.add(key)
    return duplicate ? 'same' : undefined
  }
  const rows: Row[] = []
  let duplicates = 0
  let omitted = sources.reduce((n, source) => n + read.counts[source].noYear, 0)
  plan.baseline.forEach(remember)
  for (const row of read.disturbances) {
    if (row.year < read.fromYear || row.year > throughYear) {
      omitted++
      continue
    }
    const duplicate = remember(row)
    if (duplicate) {
      if (duplicate === 'different') conflicts.push(row.name)
      duplicates++
      continue
    }
    parseShape(row.geometry, row.name)
    if (row.name.length > 200 || (row.dataBcId?.length ?? 0) > 256)
      throw Error('A source record exceeds the plan’s name or ID length.')
    rows.push({
      ...row,
      source:
        `${row.source ?? 'DataBC'} · Local read within ${read.marginMetres / 1000} km of ${target.label} (${read.fromYear}–${throughYear})`.slice(
          0,
          2000,
        ),
    })
  }
  const record: BaselineNeighbourhood = {
    label: target.label,
    sources: mode,
    readOn: read.readOn,
    fromYear: read.fromYear,
    throughYear,
    marginMetres: read.marginMetres,
    added: rows.length,
    duplicates,
    conflicts: conflicts.length,
    omitted,
  }
  return { rows, record, conflicts, key: target.key, sources, counts: read.counts, original: plan.baseline }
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
  const next = preview.rows.length ? replaceBaseline(plan, () => false, preview.rows) : plan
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
    `${read.added} added, ${read.duplicates} already present, ${read.omitted} outside the dates or undated. Patches may continue beyond the search area. Check reporting-unit coverage separately.`,
    ...(read.conflicts ? [conflictWarning(read.conflicts)] : []),
  ].join(' · ')
}
