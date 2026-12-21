import { linePath } from '@/lib/chartMarks'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { useMemo, useState } from 'react'
import { TrackGraph } from '@/components/map/TrackGraph'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { formatPace, statsRows } from '@/lib/activity/format'
import { activityStats, samplesFromFixes, type DistanceUnits } from '@/lib/activity/trackStats'
import type { FieldNote } from '@/lib/fieldNotes/notebook'

const GRAPHS = [
  { value: 'elevation', label: 'Elevation' },
  { value: 'speed', label: 'Speed' },
] as const

/**
 * The statistics PGMaps Field shows for a track (`@/lib/activity`, `docs/activity-recording.md`), for a GPS
 * track in Explorer's field notes: a recorded one or an imported GPX. Folded until opened; nothing for a
 * track whose fixes carry no times.
 */
export function TrackStatsDetails({ note, units = 'metric' }: { note: FieldNote; units?: DistanceUnits }) {
  const stats = useMemo(() => {
    const read = note.kind === 'track' ? samplesFromFixes(note.points, note.fixes) : null
    return read ? activityStats(read.samples, read.spans, { units }) : null
  }, [note.kind, note.points, note.fixes, units])
  const [graph, setGraph] = useState<'elevation' | 'speed'>('elevation')
  if (!stats) return null
  const hasElevation = stats.series.elevation.length >= 2
  const shown = hasElevation ? graph : 'speed'
  return (
    <details className="rounded-md border border-border bg-card p-2" data-testid="track-stats">
      <summary className="cursor-pointer text-sm font-medium">Track statistics</summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {statsRows(stats).map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {hasElevation && (
        <SegmentedControl className="mt-2" size="sm" label="Graph" value={shown} options={GRAPHS} onChange={setGraph} />
      )}
      <div className="mt-2">
        <TrackGraph
          projectLine={linePath}
          values={shown === 'elevation' ? stats.series.elevation : stats.series.speed}
          span={shown === 'elevation' ? stats.distanceM : stats.elapsedMs}
          x={shown === 'elevation' ? 'distance' : 'time'}
          quantity={shown}
          units={units}
        />
        <AnalysisFigureButton
          build={() =>
            shown === 'elevation'
              ? plots.lines('Elevation', 'Distance (m)', 'm', [
                  {
                    name: 'Height',
                    points: stats.series.elevation.map((v, i) => [
                      (stats.distanceM * i) / Math.max(1, stats.series.elevation.length - 1),
                      v,
                    ]),
                  },
                ])
              : plots.lines('Speed', 'Time (s)', 'm/s', [
                  {
                    name: 'Speed',
                    points: stats.series.speed.map((v, i) => [
                      ((stats.elapsedMs / 1000) * i) / Math.max(1, stats.series.speed.length - 1),
                      v,
                    ]),
                  },
                ])
          }
        />
      </div>
      {stats.splits.length > 1 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {(units === 'imperial' ? 'Mile' : 'Kilometre') +
            ' splits: ' +
            stats.splits.map((s) => formatPace(s.pace, units).replace(/ \/(km|mi)$/, '')).join(', ')}
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        {'Moving time leaves out stops of 30 s or more. ' +
          (stats.elevation.source
            ? 'Climb is GPS altitude, smoothed and counted in ' + stats.elevation.noiseM + ' m steps.'
            : 'No elevations in this track.')}
      </p>
    </details>
  )
}
