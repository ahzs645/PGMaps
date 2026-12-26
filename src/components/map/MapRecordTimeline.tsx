import type { MapTimelineState } from '@/hooks/useMapTimeline'
import { dayOf, encodeTimelineDate, mapTimeline, TIMELINE_ANCHOR, TO_DATE } from '@/lib/mapApps/mapTimelines'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'

const toSize = (size: number) => (size === TO_DATE ? 'cumulative' : size)

/** The timeline of a map described in `mapTimelines.ts`, shown while it is open and its records are in. */
export function MapRecordTimeline({
  timeline,
  counts,
  summary,
  formatValue,
}: {
  timeline: MapTimelineState
  /** Value of each bar, under the timeline's bucket keys. */
  counts?: Map<string, number>
  summary?: string
  formatValue?: (value: number) => string
}) {
  const { id, open, view, window, setDate, setWindow, close } = timeline
  if (!open || !view) return null
  const { windows, counts: valueLabel, change } = mapTimeline(id)
  return (
    <MapTimeline
      buckets={view.buckets}
      value={view.index}
      onValueChange={(index) => {
        const bucket = view.buckets[index]
        if (bucket) setDate(encodeTimelineDate(view.step, dayOf(bucket.start)))
      }}
      granularity={view.step}
      values={counts}
      formatValue={formatValue}
      valueLabel={valueLabel}
      window={
        windows.length
          ? {
              size: toSize(window),
              anchor: TIMELINE_ANCHOR,
              options: windows.map(({ value, label }) => ({ value: toSize(value), label })),
              onSizeChange: (size) => setWindow(size === 'cumulative' ? TO_DATE : size),
            }
          : undefined
      }
      change={change ? { label: change } : undefined}
      summary={summary}
      onClose={close}
    />
  )
}
