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
import { normalizeViolation } from './violation-codes'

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

  it("counts itemized rows, and says where HealthSpace's tally differs", () => {
    const untallied = inspection('02-Oct-2025', { violations: [violation({ is_critical: true }), violation()] })
    const unlisted = inspection('03-Oct-2025', { critical_violations_count: 1, non_critical_violations_count: 2 })
    expect(countInspections([untallied, unlisted])).toEqual({
      inspections: 2,
      violations: 2,
      critical: 1,
      criticalNotTallied: 1,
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
})
