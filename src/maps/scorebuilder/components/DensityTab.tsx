import { useMemo, useState } from 'react'
import { TextButton } from '@/components/ui/text-button'
import { AppSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import type { ScoredBoundaryRegion, ScoreMetricKey } from '../types'
import { formatMetricValue, getMetricDescription } from '../lib/metrics'
import { metricPickerOptions } from '../lib/metricOptions'

interface DensityTabProps {
  className?: string
  densityMetric: ScoreMetricKey
  onDensityMetricChange: (metric: ScoreMetricKey) => void
  boundarySource: BoundarySource
  regionLevel: RegionLevel
  densitySummary: { min: number; max: number; median: number; average: number } | null
  densityLeaders: ScoredBoundaryRegion[]
  selectedRegion: ScoredBoundaryRegion | null
  onRegionSelect: (regionId: string) => void
}

const COLLAPSED_LEADERS = 8

export function DensityTab({
  className,
  densityMetric,
  onDensityMetricChange,
  boundarySource,
  regionLevel,
  densitySummary,
  densityLeaders,
  selectedRegion,
  onRegionSelect,
}: DensityTabProps) {
  const metricOptions = useMemo(() => metricPickerOptions(boundarySource, regionLevel), [boundarySource, regionLevel])
  const [showAll, setShowAll] = useState(false)
  const visibleLeaders = showAll ? densityLeaders : densityLeaders.slice(0, COLLAPSED_LEADERS)

  return (
    <div className={cn('space-y-2', className)} data-score-builder-section="density">
      <div className="space-y-1">
        <label htmlFor="score-builder-density" className="text-xs font-medium text-muted-foreground">
          Heat-map metric
        </label>
        <AppSelect
          id="score-builder-density"
          triggerAriaLabel="Density metric"
          value={densityMetric}
          onValueChange={(value) => onDensityMetricChange(value as ScoreMetricKey)}
          options={metricOptions}
          triggerClassName="h-8 rounded text-xs focus:ring-1 focus:ring-cyan-500"
        />
      </div>

      {densitySummary ? (
        <>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(['median', 'average', 'min', 'max'] as const).map((stat) => (
              <div key={stat} className="rounded border border-border bg-muted/30 p-2">
                <div className="text-xs capitalize text-muted-foreground">{stat}</div>
                <div className="font-semibold text-foreground">
                  {formatMetricValue(densityMetric, densitySummary[stat], true)}
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1">
            {visibleLeaders.map((entry, index) => (
              <button
                key={`density-${entry.region.id}`}
                type="button"
                onClick={() => onRegionSelect(entry.region.id)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1.5 text-xs transition-colors hover:bg-accent',
                  selectedRegion?.region.id === entry.region.id && 'bg-cyan-50 dark:bg-cyan-950/40',
                )}
              >
                <span className="min-w-0 truncate text-left text-foreground">
                  <span className="mr-1.5 tabular-nums text-muted-foreground">{index + 1}</span>
                  {entry.region.name}
                </span>
                <span className="shrink-0 font-medium text-cyan-700 dark:text-cyan-300">
                  {formatMetricValue(densityMetric, entry.metrics[densityMetric], true)}
                </span>
              </button>
            ))}
          </div>
          {densityLeaders.length > COLLAPSED_LEADERS && (
            <TextButton onClick={() => setShowAll((current) => !current)}>
              {showAll ? 'Show fewer' : `Show all ${densityLeaders.length} regions`}
            </TextButton>
          )}
          <div className="text-xs text-muted-foreground">{getMetricDescription(densityMetric)}</div>
        </>
      ) : (
        <div className="text-xs text-muted-foreground">No values available for this density lens.</div>
      )}
    </div>
  )
}
