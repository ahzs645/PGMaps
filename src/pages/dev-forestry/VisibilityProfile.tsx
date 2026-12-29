import { FigureMenu } from '@/components/FigureMenu'
import { SectionPlot, sectionFigure, type Layer, type Rule } from '@/lib/section'
import { useMemo, useState } from 'react'

import { cn } from '@/lib/utils'

import { formatKm, formatPct } from './measureFormat'
import type { StationResult } from './types'

/** One series, so identity needs no legend — the heading names it. */
const SERIES_COLOR = '#ef4444'

type VisibilityProfileProps = {
  stations: StationResult[]
  /** Highlighted with a dashed rule: where the perspective numbers were measured. */
  assessmentIndex: number
  /** Solid rule following drive playback, in metres along the corridor. */
  positionMeters?: number | null
  onSeek?: (distanceMeters: number) => void
  className?: string
}

/**
 * How much of the block is in view at each point along the road.
 *
 * The shape is the useful part: a flat line means the block is equally exposed
 * for the whole drive, a spike means one bend does all the damage. Clicking
 * seeks drive mode there, so the chart doubles as the scrubber.
 */
export function VisibilityProfile({
  stations,
  assessmentIndex,
  positionMeters = null,
  onSeek,
  className,
}: VisibilityProfileProps) {
  const [hovered, setHovered] = useState<StationResult | null>(null)
  const layers = useMemo<Layer[]>(() => {
    const points = stations.map((s) => ({ x: s.distanceAlongMeters, y: s.visiblePercent }))
    return [
      { kind: 'area', name: 'Visible share of the block', color: SERIES_COLOR, opacity: 0.16, points },
      { kind: 'line', name: 'Visible share of the block', color: SERIES_COLOR, points },
    ]
  }, [stations])
  if (stations.length === 0) return null

  const totalMeters = stations[stations.length - 1].distanceAlongMeters
  const at = (meters: number | null) => stations.find((s) => s.distanceAlongMeters === meters)
  const peak = stations.reduce((best, station) => (station.visiblePercent > best.visiblePercent ? station : best))
  const assessment = stations[assessmentIndex] ?? null
  const viewpoint: Rule[] = assessment ? [{ x: assessment.distanceAlongMeters, dash: [3, 3], opacity: 0.45 }] : []
  const words = (s: StationResult) => `${formatPct(s.visiblePercent)} visible at ${formatKm(s.distanceAlongMeters)}`

  return (
    <FigureMenu
      className={cn('select-none', className)}
      build={() =>
        sectionFigure({
          title: 'Visible share of the block along the road',
          xLabel: 'Distance along the road (m)',
          unit: '% of the block',
          layers,
          rules: viewpoint.map((rule) => ({ ...rule, label: 'Assessment viewpoint' })),
          y: [0, 100],
        })
      }
    >
      <SectionPlot
        className="text-muted-foreground"
        label={`Visible share of the block along ${formatKm(totalMeters, 1)} of road`}
        layers={layers}
        rules={[...viewpoint, ...(positionMeters != null ? [{ x: positionMeters, color: '#0ea5e9', size: 2 }] : [])]}
        x={[0, totalMeters || 1]}
        y={[0, 100]}
        height={(width) => Math.min(150, Math.max(110, width * 0.375))}
        inset={{ top: 12, right: 8, bottom: 18, left: 26 }}
        xAxis={{
          ticks: [
            { value: 0, label: '0 km', anchor: 'start' },
            { value: totalMeters || 1, label: formatKm(totalMeters, 1), anchor: 'end' },
          ],
        }}
        // Three rules are enough to read a percentage against.
        yAxis={{ grid: true, ticks: [0, 50, 100].map((value) => ({ value, label: String(value) })) }}
        ink={{ gridOpacity: 0.25 }}
        stops={stations.map((s) => s.distanceAlongMeters)}
        onCursor={(meters) => setHovered(at(meters) ?? null)}
        onSelect={onSeek}
        readings={(meters) => [{ y: at(meters)?.visiblePercent ?? null, color: SERIES_COLOR }]}
        describe={(meters) => words(at(meters) ?? peak)}
      >
        {/* One direct label, on the worst point. */}
        {(frame, stop) =>
          stop === null &&
          peak.visiblePercent > 0 && (
            <text
              x={Math.min(frame.right - 10, Math.max(frame.left + 12, frame.x(peak.distanceAlongMeters)))}
              y={Math.max(9, frame.y(peak.visiblePercent) - 5)}
              textAnchor="middle"
              className="fill-foreground font-semibold"
              fontSize={10}
            >
              {formatPct(peak.visiblePercent, 0)}
            </text>
          )
        }
      </SectionPlot>

      <p className="mt-1 text-2xs text-muted-foreground">
        {hovered ? (
          <>
            <span className="font-medium text-foreground">{formatPct(hovered.visiblePercent)}</span> visible at{' '}
            {formatKm(hovered.distanceAlongMeters)}
          </>
        ) : positionMeters != null ? (
          // Two rules, and only one of them was ever named.
          <>
            <span className="font-medium text-foreground">Dashed</span> rule marks the assessment viewpoint,{' '}
            <span className="fixed-palette font-medium text-sky-600 dark:text-sky-400">blue</span> where you are
            standing. Click to move.
          </>
        ) : (
          'Dashed rule marks the assessment viewpoint. Click to drive from a point.'
        )}
      </p>
    </FigureMenu>
  )
}
