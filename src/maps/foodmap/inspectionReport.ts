import { inspectionDate } from './inspectionTimeline'
import type { Inspection, RestaurantWithStats, Violation } from './types'

export interface InspectionGroup {
  id: 'later' | 'period' | 'earlier' | 'other'
  inspections: Inspection[]
}

export interface InspectionCounts {
  inspections: number
  /** The itemized rows, which can outnumber HealthSpace's own tally. */
  violations: number
  /** HealthSpace's critical tally, the count the sidebar and the map use. */
  critical: number
  /** Rows marked "Critical" in the details that the tally leaves out. */
  criticalNotTallied: number
  /** Violations HealthSpace tallied without listing them. */
  notItemized: number
}

/** Newest first; an inspection with no readable date goes last. */
export function newestFirst(inspections: readonly Inspection[]): Inspection[] {
  const time = (inspection: Inspection) => inspectionDate(inspection)?.getTime() ?? -Infinity
  return [...inspections].sort((a, b) => {
    const [first, second] = [time(a), time(b)]
    return first === second ? 0 : second - first
  })
}

/**
 * One establishment's whole history as a single newest-first list, split where the map's period
 * starts and ends. `period` is always there when the split is asked for, empty or not, so the reader
 * is told when nothing falls inside it.
 */
export function groupByPeriod(
  restaurant: Pick<RestaurantWithStats, 'inspections' | 'filteredInspections'>,
): InspectionGroup[] {
  const all = newestFirst(restaurant.inspections ?? [])
  const within = new Set(restaurant.filteredInspections)
  const period = all.filter((inspection) => within.has(inspection))
  const rest = all.filter((inspection) => !within.has(inspection))
  if (period.length === 0) return [{ id: 'period', inspections: [] }, ...(rest.length ? [group('other', rest)] : [])]

  const newest = inspectionDate(period[0])
  const isLater = (inspection: Inspection) => {
    const date = inspectionDate(inspection)
    return date !== null && newest !== null && date > newest
  }
  return [
    group('later', rest.filter(isLater)),
    group('period', period),
    group(
      'earlier',
      rest.filter((inspection) => !isLater(inspection)),
    ),
  ].filter((entry) => entry.inspections.length > 0)
}

function group(id: InspectionGroup['id'], inspections: Inspection[]): InspectionGroup {
  return { id, inspections }
}

export function countInspections(inspections: readonly Inspection[]): InspectionCounts {
  const counts = {
    inspections: inspections.length,
    violations: 0,
    critical: 0,
    criticalNotTallied: 0,
    notItemized: 0,
  }
  for (const inspection of inspections) {
    const rows = inspection.violations ?? []
    const critical = inspection.critical_violations_count || 0
    const tallied = critical + (inspection.non_critical_violations_count || 0)
    counts.violations += rows.length
    counts.critical += critical
    counts.criticalNotTallied += Math.max(0, rows.filter((row) => row.is_critical).length - critical)
    counts.notItemized += Math.max(0, tallied - rows.length)
  }
  return counts
}

/** The entry to show opened: the newest with something to read, in the period when it has one. */
export function inspectionToOpen(groups: readonly InspectionGroup[]): Inspection | undefined {
  const inOrder = [...groups].sort((a, b) => Number(b.id === 'period') - Number(a.id === 'period'))
  for (const { inspections } of inOrder) {
    const found = inspections.find((inspection) => (inspection.violations?.length ?? 0) > 0)
    if (found) return found
  }
  return undefined
}

/** HealthSpace runs its saved phrases together ("a test strip.Food must…"); put the space back. */
export function spaceSentences(text: string): string {
  return text.replace(/([^\s.])\.(?=[A-Z][a-z])/g, '$1. ')
}

/** What a violation is called: its rule, or what it concerns when HealthSpace gave no rule text. */
export function violationTitle(violation: Violation, category: string): string {
  if (!violation.details_unavailable) return spaceSentences(violation.description)
  return category === 'Other' ? 'Unspecified violation' : category
}
