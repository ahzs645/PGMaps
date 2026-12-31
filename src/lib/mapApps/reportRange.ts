import { parseInspectionDate } from '../../../packages/map-apps/src/food-safety/visualization'

export type Range = { from: string; to: string }
export function validRange({ from, to }: Range) {
  const day = (s: string) =>
    !s ||
    (/^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s)
  return day(from) && day(to) && (!from || !to || from <= to)
}

export function reportWindow({ from, to }: Range) {
  return { startMs: from ? Date.parse(from) : -Infinity, endMs: to ? Date.parse(to) + 86_400_000 - 1 : Infinity }
}

/** The calendar day a report was recorded on, as `YYYY-MM-DD`. A service's timestamps are midnight
 * in British Columbia, so their UTC day is the day recorded; inspections are written "18-Mar-2024". */
export function reportDay(value: Date | string | null | undefined): string | undefined {
  if (!value) return
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : undefined
  if (/^\d{4}-\d\d-\d\d/.test(value)) return value.slice(0, 10)
  const date = parseInspectionDate(value)
  if (!date) return
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** Whether a report falls in a range of days, both ends included. It compares days, never instants:
 * the reader's time zone must not drop the last day. A report with no readable day is outside any range. */
export function inReportRange(value: Date | string | null | undefined, { from, to }: Range) {
  if (!from && !to) return true
  const day = reportDay(value)
  return !!day && (!from || day >= from) && (!to || day <= to)
}
