/**
 * The cells of a CSV file PGMaps writes, over the toolkit's writer. Text a spreadsheet would run as a
 * formula goes behind an apostrophe, and line ends, commas and quotes are quoted: a road, a block or an
 * imported label can be named anything. Each takes one value, so it can be handed to `map`.
 *
 * A whole table is `csvRows` or `toCsv` from `@pgmaps/geo-toolkit/export/csv`; reading is `parseCsv.ts`.
 * Portable: no DOM.
 */
import { csvCell } from '@pgmaps/geo-toolkit/export/csv'

/** A cell quoted only where it has to be. */
export const csvPlain = (value: unknown): string => csvCell(value, { quote: 'needed' })

/** Text always in quotes and numbers bare, so a reader can tell them apart; blank when not a finite number. */
export function csvValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  return csvCell(value)
}
