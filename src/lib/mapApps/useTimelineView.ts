import { useMemo } from 'react'
import { timelineBuckets, timelineView, type Span, type TimelineStep, type TimelineView } from './mapTimelines'

/** Buckets, position and days covered, for the web's timeline and Field's. Undefined until there are
 * records. The range may be a new object on every render. */
export function useTimelineView(
  step: TimelineStep,
  range: Span | undefined,
  date: string,
  window: number,
): TimelineView | undefined {
  const { from, to } = range ?? { from: '', to: '' }
  const buckets = useMemo(() => (from ? timelineBuckets(step, { from, to }) : undefined), [from, to, step])
  return useMemo(
    () => (buckets ? timelineView(step, buckets, { from, to }, { date, window }) : undefined),
    [buckets, step, from, to, date, window],
  )
}
