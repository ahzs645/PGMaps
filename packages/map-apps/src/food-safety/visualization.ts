import { clusterRadius } from '../clusters'
/** Defaults for the same inspection feed on the web and on the phone. */
export const foodView = { months: 12, clusterRadius, clusterMaxZoom: 13 } as const

const SHORT_MONTHS: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
}

/** Parse "18-Mar-2024" or "March 18, 2024" as a local date. */
export function parseInspectionDate(dateStr: string | undefined): Date | null {
  if (!dateStr) return null

  const short = dateStr.match(/(\d{1,2})-(\w{3})-(\d{4})/)
  if (short && SHORT_MONTHS[short[2]] !== undefined)
    return new Date(parseInt(short[3]), SHORT_MONTHS[short[2]], parseInt(short[1]))

  // Hermes and browsers need not agree on parsing a non-ISO date string.
  const long = dateStr.match(/(\w{3})\w*\s+(\d{1,2}),\s+(\d{4})/)
  if (long && SHORT_MONTHS[long[1]] !== undefined)
    return new Date(Number(long[3]), SHORT_MONTHS[long[1]], Number(long[2]))
  return null
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

export function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999)
}

export function violationWindow(month: Date, months: number) {
  const end = endOfMonth(month)
  if (!months) return { start: null, end }
  const start = startOfMonth(month)
  start.setMonth(start.getMonth() - months + 1)
  return { start, end }
}
