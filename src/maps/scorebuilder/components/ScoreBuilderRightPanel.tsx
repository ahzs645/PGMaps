import { useClipboardText } from '@/hooks/useClipboardText'
import { useMemo, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { InlineAlert, MapSidebarShell } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import { SCORE_BUILDER_EXAMPLES, SCORE_PRESETS } from '../constants'
import type { ScoredBoundaryRegion, ScoreMetricDefinition, ScoreMetricWeightMap } from '../types'
import type { ScoreBuilderExportFormat } from '../lib/exportRegions'
import type { BaselineComparisonResult, BaselineSnapshot } from '../lib/baselineComparison'
import type { ScoreDriver } from '../lib/scoreDrivers'
import type { PopulationWeightedEquitySummary } from '../lib/populationSummary'
import { RegionsTab, type RegionsTabProps } from './RegionsTab'

interface ScoreBuilderRightPanelProps {
  className?: string
  loading: boolean
  dataErrors: string[]
  metrics?: ScoreMetricDefinition[]
  weights: ScoreMetricWeightMap
  activePresetKey: string | null
  hasActiveBoundarySurface: boolean
  scoreSpread: { min: number; max: number; average: number }
  populationEquitySummary: PopulationWeightedEquitySummary | null
  regions: ScoredBoundaryRegion[]
  filteredRegions: ScoredBoundaryRegion[]
  selectedRegion: ScoredBoundaryRegion | null
  selectedRegionDrivers: ScoreDriver[]
  searchQuery: string
  onSearchQueryChange: (query: string) => void
  onRegionSelect: (regionId: string) => void
  onClearRegionSelection: () => void
  onOpenRegionInsight: (regionId: string) => void
  comparisonIds: string[]
  comparisonRegions: ScoredBoundaryRegion[]
  onToggleComparison: (regionId: string) => void
  onClearComparison: () => void
  onExport: (format: ScoreBuilderExportFormat) => void
  /** Pages that can use the index: see `useAreaScoreUses`. */
  uses?: RegionsTabProps['uses']
  onShareUrl: () => Promise<string>
  activeExampleKey: string | null
  baseline: BaselineSnapshot | null
  baselineComparison: BaselineComparisonResult | null
  onPinBaseline: () => void
  onClearBaseline: () => void
  /** The score's spatial pattern section (Moran's I and its clusters). */
  spatialPattern?: ReactNode
}

/**
 * Results-only desktop panel: the ranked regions. The equation itself is edited in the
 * equation bar and the Build view, never here. Density and correlation have their own
 * labs (`/density-lab`, `/correlation-lab`).
 */
export function ScoreBuilderRightPanel({
  className,
  loading,
  dataErrors,
  metrics,
  weights,
  activePresetKey,
  hasActiveBoundarySurface,
  scoreSpread,
  populationEquitySummary,
  regions,
  filteredRegions,
  selectedRegion,
  selectedRegionDrivers,
  searchQuery,
  onSearchQueryChange,
  onRegionSelect,
  onClearRegionSelection,
  onOpenRegionInsight,
  comparisonIds,
  comparisonRegions,
  onToggleComparison,
  onClearComparison,
  onExport,
  uses,
  onShareUrl,
  activeExampleKey,
  baseline,
  baselineComparison,
  onPinBaseline,
  onClearBaseline,
  spatialPattern,
}: ScoreBuilderRightPanelProps) {
  const { copy, status: shareStatus } = useClipboardText()

  const comparisonSet = useMemo(() => new Set(comparisonIds), [comparisonIds])
  const activeExample = useMemo(
    () => SCORE_BUILDER_EXAMPLES.find((example) => example.key === activeExampleKey) || null,
    [activeExampleKey],
  )
  const activePreset = useMemo(
    () => SCORE_PRESETS.find((preset) => preset.key === activePresetKey) || null,
    [activePresetKey],
  )
  const handleShare = () => {
    void copy(onShareUrl)
  }

  return (
    <MapSidebarShell
      className={cn('border-l border-r-0', className)}
      data-score-builder-right-panel="true"
      title={activeExample?.label || activePreset?.label || 'Custom index'}
      subtitle={
        <span className="mt-0.5 line-clamp-2 text-xs">
          {activeExample
            ? activeExample.question
            : activePreset
              ? activePreset.description
              : 'Custom weights saved in the URL.'}
        </span>
      }
      titleClassName="whitespace-normal text-base"
      headerClassName="px-4 py-3"
      actions={
        <button
          type="button"
          data-score-builder-share="true"
          disabled={shareStatus === 'pending'}
          onClick={handleShare}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-input px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {shareStatus === 'copied' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {shareStatus === 'pending'
            ? 'Copying'
            : shareStatus === 'copied'
              ? 'Copied'
              : shareStatus === 'failed'
                ? 'Failed'
                : 'Share'}
        </button>
      }
    >
      {dataErrors.length > 0 && (
        <InlineAlert tone="error" title="Unable to build scores" className="m-3 p-3">
          {dataErrors.map((err, i) => (
            <p key={i}>{err}</p>
          ))}
        </InlineAlert>
      )}

      {!hasActiveBoundarySurface && (
        <InlineAlert tone="success" title="Source grid mode" className="m-3 p-3">
          <p className="mt-1 leading-4">
            The map is showing the walkability source grid. Choose a study area to turn boundary rankings back on.
          </p>
        </InlineAlert>
      )}

      {hasActiveBoundarySurface && spatialPattern}

      {hasActiveBoundarySurface && (
        <RegionsTab
          className="p-4"
          loading={loading}
          regions={regions}
          filteredRegions={filteredRegions}
          selectedRegion={selectedRegion}
          selectedRegionDrivers={selectedRegionDrivers}
          comparisonRegions={comparisonRegions}
          comparisonSet={comparisonSet}
          metrics={metrics}
          weights={weights}
          scoreSpread={scoreSpread}
          populationEquitySummary={populationEquitySummary}
          searchQuery={searchQuery}
          onSearchQueryChange={onSearchQueryChange}
          onRegionSelect={onRegionSelect}
          onClearRegionSelection={onClearRegionSelection}
          onOpenRegionInsight={onOpenRegionInsight}
          onToggleComparison={onToggleComparison}
          onClearComparison={onClearComparison}
          onExport={onExport}
          uses={uses}
          baseline={baseline}
          baselineComparison={baselineComparison}
          onPinBaseline={onPinBaseline}
          onClearBaseline={onClearBaseline}
        />
      )}
    </MapSidebarShell>
  )
}
