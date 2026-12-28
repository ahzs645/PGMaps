import type { TimelineStep, TimelineChoice } from '@/lib/mapApps/mapTimelines'
import { TO_DATE } from '@/lib/mapApps/mapTimelines'
import type { TimelineStyle } from '@/lib/mapApps/controls'
import type { TimelineBucket } from '@pgmaps/geo-toolkit/calculations/timeline'

/** Pixels between the marks of the dial: wide enough to land on one month with a thumb. */
export const DIAL_PITCH = 14
/** The start of the window can be dragged once it stands clear of the end. */
const GRIP_ROOM = 40
const GRIP_REACH = 20
const clamp = (n: number, last: number) => Math.min(last, Math.max(0, n))

/** The styles that suit a record: a dial needs a run of dates, and the grid whole years of months. */
export function timelineStyles(step: TimelineStep, count: number): TimelineStyle[] {
  return [
    'bars',
    ...(count > 12 ? (['dial'] as const) : []),
    ...(step === 'month' && count >= 24 ? (['years'] as const) : []),
  ]
}
/** The reader's style where it suits the record. Bars too thin to land on give way to the dial. */
export function timelineStyle(chosen: TimelineStyle | undefined, step: TimelineStep, count: number, width: number) {
  const styles = timelineStyles(step, count)
  if (chosen && styles.includes(chosen)) return chosen
  return count && width / count < 4 && styles.includes('dial') ? 'dial' : 'bars'
}

/** The window choices worth offering: one as long as the record shows all of it, with nowhere to step. */
export const offeredWindows = (windows: readonly TimelineChoice[], count: number, size: number) =>
  windows.filter(({ value }) => value === size || value === TO_DATE || value < count)

export const bucketAt = (x: number, width: number, count: number) => clamp(Math.floor((x / width) * count), count - 1)
export const dialIndex = (offset: number, count: number) => clamp(Math.round(offset / DIAL_PITCH), count - 1)

/** Where the window's start can be held, or undefined when it is too close to the end. */
export function gripAt(range: { start: number; end: number }, size: number, width: number, count: number) {
  const pitch = width / count
  if (size === TO_DATE || (range.end + 1 - range.start) * pitch < GRIP_ROOM) return
  return range.start * pitch
}
export const holdsGrip = (x: number, grip: number | undefined) => grip !== undefined && Math.abs(x - grip) <= GRIP_REACH
/** The window choice nearest to one that starts under the finger. */
export function windowFrom(at: number, end: number, windows: readonly TimelineChoice[]) {
  const wanted = Math.max(1, end - at + 1)
  const sizes = windows.map(({ value }) => value).filter((value) => value !== TO_DATE)
  return sizes.reduce((best, size) => (Math.abs(size - wanted) < Math.abs(best - wanted) ? size : best), sizes[0])
}

/** Bars that carry an axis label, thinned to round years where they do not all fit. */
export function axisTicks(buckets: readonly TimelineBucket[], pitch: number, room = 44): number[] {
  const starts = buckets.flatMap((bucket, i) => (bucket.periodStart ? [i] : []))
  const ticks = starts.length ? starts : buckets.map((_, i) => i)
  const gap = ticks.length > 1 ? (ticks[ticks.length - 1] - ticks[0]) / (ticks.length - 1) : 1
  const stride = [1, 2, 5, 10, 20, 50].find((n) => n * gap * pitch >= room) ?? 100
  if (stride === 1) return ticks
  const yearly = ticks.every((i) => buckets[i].start.getMonth() === 0)
  const round = yearly ? ticks.filter((i) => buckets[i].start.getFullYear() % stride === 0) : []
  return round.length ? round : ticks.filter((_, i) => i % stride === 0)
}

/** What the axis says at a bar. Within one year, its months need no year. */
export function tickLabel(buckets: readonly TimelineBucket[], index: number) {
  const { tickLabel: label, start } = buckets[index]
  const year = start.getFullYear()
  const one = buckets[0].start.getFullYear() === year && buckets[buckets.length - 1].start.getFullYear() === year
  return one && buckets.length > 1 ? label.replace(/^([A-Z][a-z]{2}) \d{4}$/, '$1') : label
}

/** Years down and months across. The first row may start partway through its year. */
export function gridPlace(buckets: readonly TimelineBucket[], index: number) {
  const first = buckets[0].start
  const at = first.getMonth() + index
  return { row: Math.floor(at / 12), column: at % 12 }
}
export function gridIndex(buckets: readonly TimelineBucket[], row: number, column: number) {
  const index = row * 12 + column - buckets[0].start.getMonth()
  return index >= 0 && index < buckets.length ? index : undefined
}
