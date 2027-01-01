/**
 * One word for a case on the map and in the table, from its counts: a raised rule outranks an open one, an open one a
 * rule not assessed, and a case whose every rule is settled is settled. A standing, never a verdict. DOM-free.
 */
import type { CaseStanding } from './colors'
import type { CaseSummary } from './reviewFile'

export function caseStanding(
  s: Pick<CaseSummary, 'raised' | 'open' | 'notAssessed' | 'error' | 'pitPart'>,
): CaseStanding {
  if (s.pitPart) return 'evidence'
  if (s.error) return 'notAssessed'
  if (s.raised) return 'raised'
  if (s.open) return 'open'
  if (s.notAssessed) return 'notAssessed'
  return 'settled'
}

export function recordStatus(needed: number): string {
  if (needed === 0) return 'References recorded'
  return `${needed} ${needed === 1 ? 'record' : 'records'} still needed`
}
