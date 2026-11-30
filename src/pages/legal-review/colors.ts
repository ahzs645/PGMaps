/** How a case is drawn on the map by its standing: raised, waiting on answers, settled, or not assessed. */
export const CASE_COLOURS = {
  raised: '#b42318',
  open: '#b54708',
  settled: '#2f6f4f',
  notAssessed: '#667085',
  selected: '#1d4ed8',
} as const
export type CaseStanding = Exclude<keyof typeof CASE_COLOURS, 'selected'>

export const CASE_STANDING_WORDS: Record<CaseStanding, string> = {
  raised: 'A rule raised for review',
  open: 'Rules waiting on an answer',
  settled: 'Every rule settled',
  notAssessed: 'Not assessed on its date',
}
