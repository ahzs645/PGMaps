import { useMemo } from 'react'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { SegmentedControl } from './segmented-control'

export interface Observation {
  id: string
  date: string
  label: string
  tick: string
}
/** A track of actual acquisition times, including irregular dates and separate selections. */
export function ObservationTimeline({
  items,
  values,
  active,
  onActive,
  onChange,
  labels = ['Left', 'Right'],
}: {
  items: readonly Observation[]
  values: readonly [string, string]
  active: 0 | 1
  onActive: (side: 0 | 1) => void
  onChange: (index: 0 | 1, id: string) => void
  labels?: string[]
}) {
  const buckets = useMemo(
    () =>
      items.map(({ id, date, label, tick }) => {
        const start = new Date(date + 'T12:00:00')
        return { key: id, label, tickLabel: tick, start, end: start, periodStart: true }
      }),
    [items],
  )
  const selected = items.findIndex((s) => s.id === values[active])
  if (selected < 0) return null
  return (
    <div className="flex items-center gap-2 bg-background px-2 py-1 border-t">
      <div className="w-28 max-sm:w-24 shrink-0">
        <SegmentedControl
          size="sm"
          label="Timeline side"
          value={String(active)}
          onChange={(v) => onActive(v === '0' ? 0 : 1)}
          options={labels.map((label, i) => ({ label, value: String(i) }))}
        />
      </div>
      <div className="min-w-0 flex-1">
        <MapTimeline
          placement="inline"
          label="Observation date"
          buckets={buckets}
          value={selected}
          onValueChange={(i) => onChange(active, items[i].id)}
          loop
          minLabelPx={56}
        />
      </div>
    </div>
  )
}
