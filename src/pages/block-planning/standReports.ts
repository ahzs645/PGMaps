import type { ReportDataset, ReportField, ReportRow } from '@pgmaps/geo-toolkit/visualizations'
import { periodYears, requestedEntry, standWindow, type Block, type Plan, type ScheduleEntry } from './plan'
import { evaluateTreatments, finalCut, standAt } from './standDynamics'

/** A single ordinary cut keeps the planner's original semantics, including years outside the
 * projection. An inventory later than that single cut describes the replacement stand already. */
export function standTrace(plan: Plan, block: Block, entry: ScheduleEntry) {
  if (entry.year === null) return undefined
  if (entry.treatments) return evaluateTreatments(standWindow(plan), block.stand, entry.year, entry.treatments)
  if (block.stand && block.stand.year > entry.year) return undefined
  return evaluateTreatments({ first: entry.year, last: entry.year }, block.stand, entry.year, [finalCut])
}

const common: ReportField[] = [
  { key: 'Block', label: 'Block', type: 'string' },
  { key: 'BlockId', label: 'Block ID', type: 'string' },
  { key: 'ScheduleId', label: 'Schedule ID', type: 'string' },
  { key: 'Schedule', label: 'Schedule', type: 'string' },
  { key: 'Year', label: 'Year', type: 'number', additive: false, decimals: 0 },
  { key: 'Age', label: 'Stand age', type: 'number', unit: 'yr', additive: false, decimals: 0 },
  { key: 'Source', label: 'Inventory source', type: 'string' },
]

/** Named blocks and schedules need not be unique. Disambiguate only when a label repeats. */
function names(items: { name: string; id: string }[]) {
  const counts = new Map<string, number>()
  for (const { name } of items) counts.set(name, (counts.get(name) ?? 0) + 1)
  return ({ name, id }: { name: string; id: string }) => (counts.get(name) === 1 ? name : `${name} (${id})`)
}

export function standReports(plan: Plan): ReportDataset[] {
  const studies: ReportDataset[] = []
  const entries: ReportRow[] = []
  const growth: ReportRow[] = []
  const blockLabel = names(plan.blocks)
  const scheduleLabel = names(plan.schedules)
  const periods = periodYears(plan.area.startYear)
  const treated = new Set(
    plan.schedules.flatMap((s) => Object.keys(s.entries).filter((id) => s.entries[id].treatments)),
  )
  for (const block of plan.blocks) {
    if (!block.stand && !treated.has(block.id)) continue
    for (const schedule of plan.schedules) {
      const entry = requestedEntry(plan, schedule.id, block.id)
      const run = standTrace(plan, block, entry)
      const context = {
        Block: blockLabel(block),
        BlockId: block.id,
        ScheduleId: schedule.id,
        Schedule: scheduleLabel(schedule),
        Source: block.stand?.source ?? null,
      }
      if (block.stand)
        for (const year of periods) {
          const { age, volume } = standAt(block.stand, year, run)
          growth.push({ ...context, Year: year, Age: age, Volume: volume })
        }
      for (const step of run?.steps ?? []) {
        entries.push({
          ...context,
          Year: step.year,
          Treatment: step.name,
          Age: step.age,
          MinAge: step.minAge,
          Removed: step.removed,
          Removal: step.removePercent,
          Status: run?.reason ? 'Deferred' : 'Scheduled',
          Reason: run?.reason ?? null,
        })
      }
    }
  }
  // Keep large inventories legible and avoid connecting the last year of one block to the first
  // year of the next. In table mode each block has its own set of year rows.
  const pivot = { rows: ['Block', 'Year'], columns: ['Schedule'], aggregation: 'single' as const }
  if (growth.length) {
    const measure = growth.some((p) => p.Volume !== null) ? 'Volume' : 'Age'
    const chart = growth.length / periods.length <= 10
    studies.push({
      id: 'standGrowth',
      label: 'Stand growth',
      description:
        'Year-end age and standing volume from the supplied yield curves. Missing volume means no curve coverage.',
      rows: growth,
      fields: [
        ...common,
        { key: 'Volume', label: 'Standing volume', type: 'number', unit: 'm³/ha', decimals: 1, additive: false },
      ],
      pivot: chart
        ? { rows: ['Year'], columns: ['Block', 'Schedule'], aggregation: 'single', measure }
        : { ...pivot, measure },
      chart: chart ? 'lines' : 'none',
    })
  }
  if (entries.length) {
    const groups = new Set(entries.map((e) => JSON.stringify([e.BlockId, e.Year]))).size
    const schedules = new Set(entries.map((e) => e.ScheduleId)).size
    studies.push({
      id: 'treatments',
      label: 'Treatment schedule',
      description:
        'One row per proposed entry. Deferred packages have no removals. Age is measured before the treatment.',
      rows: entries,
      fields: [
        ...common,
        { key: 'Treatment', label: 'Activity', type: 'string' },
        { key: 'Status', label: 'Status', type: 'string' },
        { key: 'Reason', label: 'Deferral reason', type: 'string' },
        { key: 'MinAge', label: 'Minimum age', type: 'number', unit: 'yr', decimals: 0, additive: false },
        { key: 'Removal', label: 'Proposed removal', type: 'number', unit: '%', decimals: 0, additive: false },
        { key: 'Removed', label: 'Volume removed', type: 'number', unit: 'm³/ha', decimals: 1, additive: false },
      ],
      pivot: { ...pivot, measure: entries.some((s) => s.Removed !== null) ? 'Removed' : 'Removal' },
      chart: groups > 60 || schedules > 10 || groups * schedules > 360 ? 'none' : 'matrix',
    })
  }
  return studies
}
