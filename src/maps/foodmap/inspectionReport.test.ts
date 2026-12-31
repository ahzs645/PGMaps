import { describe, expect, it } from 'vitest'
import {
  countInspections,
  groupByPeriod,
  inspectionToOpen,
  newestFirst,
  spaceSentences,
  violationTitle,
} from './inspectionReport'
import type { Inspection, Violation } from './types'
import { normalizeViolation, withMarkedCounts } from './violation-codes'

const violation = (over: Partial<Violation> = {}): Violation => ({
  code: '306',
  description: 'Premises',
  observation: '',
  ...over,
})
const inspection = (date: string, over: Partial<Inspection> = {}): Inspection => ({
  date,
  hazard_rating: 'Low',
  critical_violations_count: 0,
  non_critical_violations_count: 0,
  violations: [],
  ...over,
})

describe('inspection report', () => {
  const later = inspection('02-Jun-2026')
  const inside = inspection('02-Oct-2025', { violations: [violation()] })
  const earlier = inspection('10-Mar-2023', { violations: [violation()] })
  const undated = inspection('')

  it('orders the record newest first, undated last', () => {
    expect(newestFirst([undated, earlier, later, inside])).toEqual([later, inside, earlier, undated])
  })

  it('splits the record where the period starts and ends', () => {
    const groups = groupByPeriod({
      inspections: [earlier, undated, inside, later],
      filteredInspections: [inside],
    })
    expect(groups).toEqual([
      { id: 'later', inspections: [later] },
      { id: 'period', inspections: [inside] },
      { id: 'earlier', inspections: [earlier, undated] },
    ])
    expect(inspectionToOpen(groups)).toBe(inside)
  })

  it('keeps an empty period in the list and opens the newest report outside it', () => {
    const groups = groupByPeriod({ inspections: [earlier, later], filteredInspections: [] })
    expect(groups).toEqual([
      { id: 'period', inspections: [] },
      { id: 'other', inspections: [later, earlier] },
    ])
    expect(inspectionToOpen(groups)).toBe(earlier)
    expect(inspectionToOpen(groupByPeriod({ inspections: [later], filteredInspections: [later] }))).toBeUndefined()
  })

  it('counts itemized rows, and those HealthSpace counted without listing', () => {
    const untallied = inspection('02-Oct-2025', { violations: [violation(), violation()] })
    const unlisted = inspection('03-Oct-2025', { critical_violations_count: 1, non_critical_violations_count: 2 })
    expect(countInspections([untallied, unlisted])).toEqual({
      inspections: 2,
      violations: 2,
      critical: 1,
      notItemized: 3,
    })
  })

  it('separates sentences HealthSpace runs together, and nothing else', () => {
    expect(spaceSentences('Use a test strip.Food must be kept at 4.5 C [s. 14(2)].')).toBe(
      'Use a test strip. Food must be kept at 4.5 C [s. 14(2)].',
    )
    expect(spaceSentences('Already spaced. Fine... Good')).toBe('Already spaced. Fine... Good')
  })

  it('titles a violation by its rule, or by what it concerns without one', () => {
    expect(violationTitle(violation(), 'Contamination')).toBe('Premises')
    expect(violationTitle(violation({ details_unavailable: true }), 'Contamination')).toBe('Contamination')
    expect(violationTitle(violation({ details_unavailable: true }), 'Other')).toBe('Unspecified violation')
  })

  it("keeps HealthSpace's Critical badge when its rule text is filled in", () => {
    expect(normalizeViolation(violation({ description: 'Critical' })).is_critical).toBe(true)
    expect(normalizeViolation(violation({ description: 'Non-Critical' })).is_critical).toBe(false)
  })

  it("counts the marked rows as critical, not the file's figure", () => {
    const counts = (over: Partial<Inspection>) => {
      const counted = withMarkedCounts(inspection('02-Oct-2025', over))
      return [counted.critical_violations_count, counted.non_critical_violations_count]
    }
    const rows = [
      violation({ code: '301', description: 'Critical' }),
      violation({ code: '302', description: 'Critical Repeat' }),
      violation({ description: 'Repeat' }),
      violation(),
    ]
    // The scraper files HealthSpace's non-critical figure as the critical one.
    expect(counts({ violations: rows, critical_violations_count: 2 })).toEqual([2, 2])
    expect(counts({ violations: rows.slice(0, 1) })).toEqual([1, 0])
    expect(counts({ violations: rows.slice(3), critical_violations_count: 3 })).toEqual([0, 3])
    // Counting again, or counting a corrected file, changes nothing.
    expect(counts({ violations: rows, critical_violations_count: 2, non_critical_violations_count: 2 })).toEqual([2, 2])
    expect(counts({ violations: [], critical_violations_count: 1 })).toEqual([1, 0])
  })
})
