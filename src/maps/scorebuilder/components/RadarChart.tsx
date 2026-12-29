import { FigureMenu } from '@/components/FigureMenu'
import { useMemo, useState } from 'react'
import { textWidth } from '@/lib/section'
import { cn } from '@/lib/utils'
import { RadarPlot } from '../../../../vendor/graph-kit/src/react/RadarPlot'
import { SCORE_METRICS } from '../constants'
import type { ScoredBoundaryRegion, ScoreMetricDefinition, ScoreMetricKey, ScoreMetricWeightMap } from '../types'

interface RadarChartProps {
  regions: ScoredBoundaryRegion[]
  weights: ScoreMetricWeightMap
  /** Built-ins plus the user's recipe metrics, so custom terms get an axis too. */
  metrics?: ScoreMetricDefinition[]
  className?: string
}

const COLORS = ['#06b6d4', '#f59e0b', '#10b981']
const INK = { text: 'hsl(var(--muted-foreground))', grid: 'hsl(var(--border))', halo: 'hsl(var(--background))' }

/** A metric the region has no value for is a gap, never a zero. */
const share = (region: ScoredBoundaryRegion, key: ScoreMetricKey) => {
  const value: number | null | undefined = region.normalizedMetrics[key]
  return value == null || !Number.isFinite(value) ? null : value
}

export function RadarChart({ regions, weights, metrics = SCORE_METRICS, className }: RadarChartProps) {
  const [axis, setAxis] = useState<number | null>(null)
  const active = useMemo(() => metrics.filter((m) => weights[m.key] !== 0), [metrics, weights])
  const axes = useMemo(() => active.map((m) => ({ id: String(m.key), label: m.shortLabel, title: m.label })), [active])
  const series = useMemo(
    () =>
      regions.map((region, i) => ({
        id: String(region.region.id),
        color: COLORS[i % COLORS.length],
        values: active.map((m) => share(region, m.key)),
      })),
    [regions, active],
  )
  if (axes.length < 3) {
    return (
      <div className={cn('flex items-center justify-center text-xs text-muted-foreground p-4', className)}>
        Need at least 3 active metrics for radar chart.
      </div>
    )
  }
  const at = axis !== null && axis < active.length ? axis : null
  const read = (value: number | null) => (value === null ? 'no data' : value.toFixed(2))
  return (
    <FigureMenu
      className={className}
      label="Radar figure"
      build={() => ({
        kind: 'radar',
        version: 1,
        options: {
          title: 'Regional comparison',
          description: 'PGMaps-derived normalized values for the active metrics. Each axis lists the applied weight.',
        },
        axes: active.map((m) => ({ label: m.label, weight: weights[m.key] })),
        series: series.map(({ color, values }, i) => ({ name: regions[i].region.name, color, values })),
      })}
      disabled={!regions.length}
    >
      <RadarPlot
        label="Regional comparison by metric"
        axes={axes}
        series={series}
        measure={textWidth}
        ink={INK}
        onCursor={setAxis}
        describe={(i) =>
          i === null
            ? regions.map((r) => `${r.region.name}: score ${r.score.toFixed(1)}`).join(', ')
            : `${active[i].label}: ${regions.map((r, n) => `${r.region.name} ${read(series[n].values[i])}`).join(', ')}`
        }
      />
      <p aria-hidden className="mt-1 truncate text-center text-xs text-muted-foreground" data-testid="radar-reading">
        {at === null ? 'Overall score' : active[at].label}
      </p>
      <div className="mt-1 flex flex-wrap justify-center gap-3 text-xs">
        {regions.map((region, i) => (
          <div key={region.region.id} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: series[i].color }} />
            <span className="font-medium text-foreground">
              #{region.rank} {region.region.name.slice(0, 20)}
            </span>
            <span className="tabular-nums text-muted-foreground">
              ({at === null ? region.score.toFixed(1) : read(series[i].values[at])})
            </span>
          </div>
        ))}
      </div>
    </FigureMenu>
  )
}
