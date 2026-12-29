import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { histogram } from '@/lib/histogram'
import { histogramFigure } from '@/lib/analysisFigures'
import { IndexLabResultCard } from '@pgmaps/geo-toolkit/index-lab/react'
import { useMemo, useState } from 'react'
import { ArrowUpRight, Download, Image as ImageIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { CollapsibleSection, InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { DEFAULT_LOCALE } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SCORE_METRICS } from '../constants'
import type { ScoredBoundaryRegion, ScoreMetricDefinition, ScoreMetricWeightMap } from '../types'
import type { ScoreBuilderExportFormat } from '../lib/exportRegions'
import { formatMetricValue, formatScore } from '../lib/metrics'
import { driverSummary, type ScoreDriver } from '../lib/scoreDrivers'
import type { PopulationWeightedEquitySummary } from '../lib/populationSummary'
import type { BaselineComparisonResult, BaselineSnapshot } from '../lib/baselineComparison'
import { MAX_VISIBLE_REGION_ROWS } from './scoreBuilderPanelUtils'
import { BaselineComparisonCard } from './BaselineComparisonCard'
import { RadarChart } from './RadarChart'

export interface RegionsTabProps {
  className?: string
  loading: boolean
  dataErrors?: string[]
  regions: ScoredBoundaryRegion[]
  filteredRegions: ScoredBoundaryRegion[]
  selectedRegion: ScoredBoundaryRegion | null
  selectedRegionDrivers: ScoreDriver[]
  comparisonRegions: ScoredBoundaryRegion[]
  comparisonSet: Set<string>
  metrics?: ScoreMetricDefinition[]
  weights: ScoreMetricWeightMap
  scoreSpread: { min: number; max: number; average: number }
  populationEquitySummary?: PopulationWeightedEquitySummary | null
  searchQuery: string
  onSearchQueryChange: (query: string) => void
  onRegionSelect: (regionId: string) => void
  onClearRegionSelection: () => void
  onOpenRegionInsight: (regionId: string) => void
  onToggleComparison: (regionId: string) => void
  onClearComparison: () => void
  onExport: (format: ScoreBuilderExportFormat) => void
  /** Pages that can use the index: see `useAreaScoreUses`. */
  uses?: { id: string; label: string; onSelect: () => void }[]
  baseline: BaselineSnapshot | null
  baselineComparison: BaselineComparisonResult | null
  onPinBaseline: () => void
  onClearBaseline: () => void
}

const COMPARED_METRIC_LIMIT = 6

export function RegionsTab({
  className,
  loading,
  dataErrors = [],
  regions,
  filteredRegions,
  selectedRegion,
  selectedRegionDrivers,
  comparisonRegions,
  comparisonSet,
  metrics = SCORE_METRICS,
  weights,
  scoreSpread,
  populationEquitySummary = null,
  searchQuery,
  onSearchQueryChange,
  onRegionSelect,
  onClearRegionSelection,
  onOpenRegionInsight,
  onToggleComparison,
  onClearComparison,
  onExport,
  uses = [],
  baseline,
  baselineComparison,
  onPinBaseline,
  onClearBaseline,
}: RegionsTabProps) {
  // The expanded row count is tied to the query it was expanded for, so a new search resets it.
  const [pagination, setPagination] = useState({ query: searchQuery, count: MAX_VISIBLE_REGION_ROWS })
  const visibleCount = pagination.query === searchQuery ? pagination.count : MAX_VISIBLE_REGION_ROWS
  const visibleRows = useMemo(() => filteredRegions.slice(0, visibleCount), [filteredRegions, visibleCount])
  const remainingRows = Math.max(0, filteredRegions.length - visibleRows.length)
  const [equityOpen, setEquityOpen] = useState(false)
  const weightedMetrics = metrics.filter((m) => !!weights[m.key])

  // Region cards summarize the heaviest active metric; a fixed metric would
  // read as 0 whenever its data source is switched off.
  const topWeightedMetric = useMemo<ScoreMetricDefinition | null>(() => {
    let top: ScoreMetricDefinition | null = null
    let topWeight = 0
    for (const metric of metrics) {
      const weight = Math.abs(weights[metric.key] ?? 0)
      if (weight > topWeight) {
        top = metric
        topWeight = weight
      }
    }
    return top
  }, [metrics, weights])

  return (
    <div className={cn('space-y-3', className)} data-score-builder-section="regions">
      <div className="space-y-2 rounded-lg border border-border bg-muted/10 p-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <SearchInput
            icon
            value={searchQuery}
            onChange={(event) => onSearchQueryChange(event.target.value)}
            onClear={() => onSearchQueryChange('')}
            placeholder="Search by code or name..."
            aria-label="Search regions"
            wrapperClassName="min-w-0 flex-1"
            className="focus:ring-cyan-500 md:text-xs"
          />
          <div className="flex gap-1">
            <button
              onClick={() => onExport('csv')}
              title="Export CSV"
              aria-label="Export CSV"
              className="rounded-md border border-input p-2 text-muted-foreground transition-colors hover:text-foreground"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              onClick={() => onExport('geojson')}
              title="Export GeoJSON"
              aria-label="Export GeoJSON"
              className="rounded-md border border-input px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              .geo
            </button>
            <button
              onClick={() => onExport('png')}
              title="Export map image (PNG)"
              aria-label="Export map image"
              className="rounded-md border border-input p-2 text-muted-foreground transition-colors hover:text-foreground"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
            <button
              onClick={() => onExport('pdf')}
              title="Export PDF report"
              aria-label="Export PDF report"
              className="rounded-md border border-input px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              PDF
            </button>
          </div>
        </div>
        {uses.map(({ id, label, onSelect }) => (
          <Button key={id} variant="outline" size="sm" className="w-full" onClick={onSelect}>
            {label}
            <ArrowUpRight className="size-4" />
          </Button>
        ))}
        <div className="flex items-center justify-between" data-score-builder-region-stats="true">
          <span>
            {filteredRegions.length} of {regions.length} regions
          </span>
          {filteredRegions.length > visibleRows.length && <span>Showing {visibleRows.length}</span>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>
            Score range {formatScore(scoreSpread.min)} - {formatScore(scoreSpread.max)}
          </span>
          <span>Avg {formatScore(scoreSpread.average)}</span>
          {filteredRegions.length > 0 && (
            <AnalysisFigureButton
              label="Score histogram"
              build={() => {
                const h = histogram(filteredRegions.map((region) => region.score))
                return histogramFigure(h, 'PGMaps-derived scores · filtered regions', 'regions', [
                  { value: h.mean, label: 'Mean score' },
                ])
              }}
            />
          )}
        </div>
      </div>

      <BaselineComparisonCard
        baseline={baseline}
        comparison={baselineComparison}
        onPinBaseline={onPinBaseline}
        onClearBaseline={onClearBaseline}
      />

      {populationEquitySummary && (
        <CollapsibleSection
          open={equityOpen}
          onOpenChange={setEquityOpen}
          label="Population equity"
          // The one-line narrative while folded; the full sentence once open.
          summary={equityOpen ? undefined : populationEquitySummary.narrative}
          className="rounded-lg border border-cyan-200 bg-cyan-50/70 text-cyan-950 dark:border-cyan-900/60 dark:bg-cyan-950/20 dark:text-cyan-100"
          contentClassName="px-3 pb-3 text-xs"
        >
          <p className="font-semibold">{populationEquitySummary.narrative}</p>
          <p className="mt-1 text-cyan-800/80 dark:text-cyan-200/80">
            {populationEquitySummary.priorityPopulation.toLocaleString(DEFAULT_LOCALE)} of{' '}
            {populationEquitySummary.totalPopulation.toLocaleString(DEFAULT_LOCALE)} people ·{' '}
            {populationEquitySummary.priorityRegionCount} regions
          </p>
        </CollapsibleSection>
      )}

      {dataErrors.length > 0 && (
        <InlineAlert tone="error" title="Data loading issues" className="p-3">
          {dataErrors.map((err, i) => (
            <p key={i}>{err}</p>
          ))}
        </InlineAlert>
      )}

      {comparisonRegions.length > 0 && (
        <InlineAlert tone="warning" className="rounded-lg p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-900 dark:text-amber-100">
              Compare ({comparisonRegions.length}/3)
            </span>
            <button
              onClick={onClearComparison}
              className="text-xs text-amber-700 hover:text-amber-900 dark:text-amber-300"
            >
              Clear
            </button>
          </div>
          <div className="space-y-1">
            {comparisonRegions.map((r) => (
              <div key={r.region.id} className="flex items-center justify-between text-xs">
                <span className="truncate text-amber-900 dark:text-amber-100">
                  #{r.rank} {r.region.name}
                </span>
                <span className="font-semibold text-amber-700 dark:text-amber-300">{formatScore(r.score)}</span>
              </div>
            ))}
          </div>
          {comparisonRegions.length >= 2 && (
            <>
              <RadarChart regions={comparisonRegions} weights={weights} metrics={metrics} className="mt-2" />
              <TableFrame bordered={false} className="mt-2">
                <EngineeringTable>
                  <thead>
                    <tr className="text-amber-700 dark:text-amber-300">
                      <ColumnHeader label="Metric" className="text-left" />
                      {comparisonRegions.map((r) => (
                        <ColumnHeader key={r.region.id} label={r.region.name.slice(0, 12)} />
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {weightedMetrics.slice(0, COMPARED_METRIC_LIMIT).map((m) => (
                      <tr key={m.key} className="text-amber-800 dark:text-amber-200">
                        <td className="text-left">{m.shortLabel}</td>
                        {comparisonRegions.map((r) => (
                          <td key={r.region.id} className="font-mono">
                            {formatMetricValue(m, r.metrics[m.key], true)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </EngineeringTable>
              </TableFrame>
              {weightedMetrics.length > COMPARED_METRIC_LIMIT && (
                <p className="mt-1 text-2xs text-amber-800 dark:text-amber-200">
                  Showing the first {COMPARED_METRIC_LIMIT} of {weightedMetrics.length} weighted metrics.
                </p>
              )}
            </>
          )}
        </InlineAlert>
      )}

      {selectedRegion && (
        <div className="rounded-lg border border-cyan-300/50 bg-cyan-50 p-3 dark:border-cyan-900/70 dark:bg-cyan-950/25">
          <div className="mb-2">
            <div className="text-sm font-semibold text-cyan-900 dark:text-cyan-100">{selectedRegion.region.name}</div>
            <div className="text-xs text-cyan-700 dark:text-cyan-300">
              Rank #{selectedRegion.rank} | Score {formatScore(selectedRegion.score)}
            </div>
            <div className="mt-0.5 text-xs font-medium text-cyan-800 dark:text-cyan-200">
              {selectedRegion.rankConfidence} · rank #{selectedRegion.rankInterval[0]}-#
              {selectedRegion.rankInterval[1]} · score {formatScore(selectedRegion.scoreInterval[0])}-
              {formatScore(selectedRegion.scoreInterval[1])}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs text-cyan-800 dark:text-cyan-200">
            <div>Area: {selectedRegion.region.areaKm2.toFixed(1)} km²</div>
            <div>Sensors: {selectedRegion.counts.monitorCount.toLocaleString(DEFAULT_LOCALE)}</div>
            <div>Parks: {selectedRegion.counts.parkCount.toLocaleString(DEFAULT_LOCALE)}</div>
            <div>Restaurants: {selectedRegion.counts.restaurantCount.toLocaleString(DEFAULT_LOCALE)}</div>
            <div>Coverage: {(selectedRegion.dataCoverageScore * 100).toFixed(0)}%</div>
          </div>
          {selectedRegionDrivers.length > 0 && (
            <div className="mt-2 text-xs text-cyan-800 dark:text-cyan-200">
              Top drivers: {driverSummary(selectedRegionDrivers)}
            </div>
          )}
          <div className="mt-2 flex items-center gap-2">
            <button
              data-score-builder-region-insight={selectedRegion.region.id}
              onClick={() => onOpenRegionInsight(selectedRegion.region.id)}
              className="rounded border border-cyan-400/70 bg-white/70 px-2 py-1 text-xs font-medium text-cyan-900 transition-colors hover:bg-white dark:border-cyan-800 dark:bg-cyan-950/20 dark:text-cyan-100"
            >
              View Insight
            </button>
            <button
              onClick={() => onToggleComparison(selectedRegion.region.id)}
              className={cn(
                'rounded border px-2 py-1 text-xs transition-colors',
                comparisonSet.has(selectedRegion.region.id)
                  ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-200'
                  : 'border-cyan-300/70 text-cyan-800 hover:bg-cyan-100/70 dark:border-cyan-900 dark:text-cyan-300',
              )}
            >
              {comparisonSet.has(selectedRegion.region.id) ? 'Unpin' : 'Compare'}
            </button>
            <button
              onClick={onClearRegionSelection}
              className="rounded border border-cyan-300/70 px-2 py-1 text-xs text-cyan-800 transition-colors hover:bg-cyan-100/70 dark:border-cyan-900 dark:text-cyan-300 dark:hover:bg-cyan-950/40"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <ListState loading loadingLabel="Building region scores..." className="min-h-24" />
      ) : (
        <div className="space-y-2">
          {visibleRows.map((entry) => {
            const selected = selectedRegion?.region.id === entry.region.id
            const pinned = comparisonSet.has(entry.region.id)
            // Drivers and confidence intervals render only for the selected row to keep the list scannable.
            const topDrivers = selected ? selectedRegionDrivers : []
            return (
              <IndexLabResultCard
                key={entry.region.id}
                result={{
                  id: entry.region.id,
                  label: entry.region.name,
                  score: entry.score,
                  rank: entry.rank,
                  dataCoverageScore: entry.dataCoverageScore,
                }}
                selected={selected}
                highlighted={pinned}
                onSelect={() => onRegionSelect(entry.region.id)}
                scoreLabel={formatScore(entry.score)}
                subtitle={
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="line-clamp-1">
                      Code {entry.region.code}
                      {topWeightedMetric && (
                        <>
                          {' | '}
                          {topWeightedMetric.label}{' '}
                          {formatMetricValue(topWeightedMetric, entry.metrics[topWeightedMetric.key] ?? 0, true)}
                        </>
                      )}
                    </span>
                    {entry.dataCoverageScore < 0.6 && <Badge tone="warning">Thin data</Badge>}
                  </div>
                }
                details={
                  selected && (
                    <>
                      {topDrivers.length > 0 && (
                        <div className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                          Top: {driverSummary(topDrivers)}
                        </div>
                      )}
                      <div className="mt-1 text-xs text-muted-foreground">
                        {entry.rankConfidence} · rank #{entry.rankInterval[0]}-{entry.rankInterval[1]} · score{' '}
                        {formatScore(entry.scoreInterval[0])}-{formatScore(entry.scoreInterval[1])}
                      </div>
                    </>
                  )
                }
                actions={
                  <button
                    data-score-builder-region-insight={entry.region.id}
                    onClick={() => onOpenRegionInsight(entry.region.id)}
                    className="rounded border border-input px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Insight
                  </button>
                }
              />
            )
          })}
          {remainingRows > 0 && (
            <button
              type="button"
              onClick={() => setPagination({ query: searchQuery, count: visibleCount + MAX_VISIBLE_REGION_ROWS })}
              className="w-full rounded-lg border border-dashed border-input px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-cyan-400 hover:text-foreground"
            >
              Show {Math.min(MAX_VISIBLE_REGION_ROWS, remainingRows)} more (
              {remainingRows.toLocaleString(DEFAULT_LOCALE)} remaining)
            </button>
          )}
          {visibleRows.length === 0 && <EmptyHint className="p-3">No regions match this filter.</EmptyHint>}
        </div>
      )}
    </div>
  )
}
