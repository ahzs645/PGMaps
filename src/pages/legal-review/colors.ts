/**
 * How a case is drawn on the map by its standing, in the legal pages' palette (`legal-theme.css`):
 * raised amber, waiting on answers blue, settled green, not assessed grey; the selected case in ink.
 */
export const CASE_COLOURS = {
  raised: '#b5651d',
  open: '#2f63a8',
  settled: '#1f7a52',
  notAssessed: '#8a948e',
  selected: '#1c2420',
} as const
export type CaseStanding = Exclude<keyof typeof CASE_COLOURS, 'selected'>

export const CASE_STANDING_WORDS: Record<CaseStanding, string> = {
  raised: 'A rule raised for review',
  open: 'Rules waiting on an answer',
  settled: 'Every rule settled',
  notAssessed: 'Not assessed on its date',
}
