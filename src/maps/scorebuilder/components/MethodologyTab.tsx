import * as plots from '@/lib/plotExport'
import { FigureMenu } from '@/components/FigureMenu'
import { BookOpen } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { SCORE_INDEX_MODULE_LABELS, SCORE_METRICS, SCORE_PRESETS, getScorePresetMethodology } from '../constants'
import type { ScoreComponentSummary, ScoreMetricDefinition, ScoreMetricWeightMap, ScoreMethodSettings } from '../types'
import { formatShare } from '../lib/equationModel'
import { formatScore } from '../lib/metrics'
import { formatAggregationMethod, formatNormalizationMethod } from './scoreBuilderPanelUtils'

interface MethodologyTabProps {
  className?: string
  weights: ScoreMetricWeightMap
  /** Built-ins plus the user's recipe metrics, so custom terms are documented too. */
  metrics?: ScoreMetricDefinition[]
  methodSettings: ScoreMethodSettings
  componentSummaries: ScoreComponentSummary[]
  activePreset: (typeof SCORE_PRESETS)[number] | null
}

export function MethodologyTab({
  className = 'p-4',
  weights,
  metrics = SCORE_METRICS,
  methodSettings,
  componentSummaries,
  activePreset,
}: MethodologyTabProps) {
  const activeMetrics = metrics.filter((metric) => weights[metric.key] !== 0)
  const presetMethodology = activePreset ? getScorePresetMethodology(activePreset) : null

  return (
    <div className={`space-y-3 ${className}`} data-score-builder-section="methodology">
      <div className="rounded-lg border border-border bg-background p-3">
        <div className="mb-2 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-cyan-600" />
          <div className="text-sm font-semibold text-foreground">COINr-lite method</div>
        </div>
        <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
          <p>
            PGMaps builds a transparent composite indicator from normalized boundary metrics, signed user weights, and
            the selected aggregation method.
          </p>
          <p>
            Current settings: {formatNormalizationMethod(methodSettings.normalization)} normalization,{' '}
            {formatAggregationMethod(methodSettings.aggregation)} aggregation, missing data set to{' '}
            {methodSettings.missingData}.
          </p>
          <p>
            Scores are relative to the currently loaded boundary level; filters do not redefine percentiles. Use for
            planning triage, not validated exposure, health, or funding eligibility determination.
          </p>
        </div>
      </div>

      {presetMethodology && (
        <div className="rounded-lg border border-border bg-background p-3">
          <div className="mb-2 text-sm font-semibold text-foreground">Preset methodology notes</div>
          <div className="space-y-2 text-xs text-muted-foreground">
            <div>
              <span className="font-semibold text-foreground">Purpose:</span> {presetMethodology.purpose}
            </div>
            <div>
              <span className="font-semibold text-foreground">Included components:</span>{' '}
              {presetMethodology.components.join(', ') || 'Custom metric set'}
            </div>
            <div>
              <span className="font-semibold text-foreground">Preset normalization:</span>{' '}
              {presetMethodology.normalization}
            </div>
            {presetMethodology.proxy && (
              <InlineAlert tone="warning">
                Proxy recipe. Use it for screening and conversation, not as a validated health, exposure, or EJ index.
              </InlineAlert>
            )}
            <div>
              <div className="font-semibold text-foreground">Known limits</div>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {presetMethodology.knownLimits.map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
            </div>
            <div>
              <div className="font-semibold text-foreground">Data still needed</div>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {presetMethodology.dataNeeded.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {componentSummaries.length > 0 && (
        <div className="rounded-lg border border-border bg-background p-3">
          <div className="mb-2 text-sm font-semibold text-foreground">Component sub-scores</div>
          <FigureMenu
            className="space-y-2"
            build={() =>
              plots.bars(
                'Component sub-scores',
                'Score',
                componentSummaries.map((component) => component.label),
                [{ name: 'Score', color: '#06b6d4', values: componentSummaries.map((component) => component.score) }],
                false,
                undefined,
                true,
              )
            }
          >
            {componentSummaries.map((component) => (
              <div key={component.key}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">{component.label}</span>
                  <span className="text-muted-foreground">
                    {formatScore(component.score)}
                    {component.weightShare !== null &&
                      ` · ${formatShare(component.weightShare)} of ${component.shareOf}`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-cyan-500" style={{ width: `${component.score}%` }} />
                </div>
              </div>
            ))}
          </FigureMenu>
        </div>
      )}

      <div className="rounded-lg border border-border bg-background p-3">
        <div className="mb-2 text-sm font-semibold text-foreground">Active indicator metadata</div>
        <div className="space-y-2">
          {activeMetrics.map((metric) => (
            <div key={metric.key} className="rounded border border-border bg-muted/15 p-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-foreground">{metric.label}</div>
                <Badge>{metric.uncertainty} uncertainty</Badge>
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {metric.directionLabel} · weight {weights[metric.key]} · {metric.dataSourceLabel} ·{' '}
                {metric.spatialMethod}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {metric.freshnessLabel} · {metric.comparisonBasis}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Module{' '}
                {
                  SCORE_INDEX_MODULE_LABELS[
                    methodSettings.metricModuleOverrides[metric.key] || metric.indexModule || 'localContext'
                  ]
                }{' '}
                · domain {metric.indexDomain || 'local context'} · {metric.proxyLevel || 'proxy'} metric
              </div>
              {metric.caveat && <div className="mt-1 text-xs text-amber-700 dark:text-amber-300">{metric.caveat}</div>}
            </div>
          ))}
          {activeMetrics.length === 0 && (
            <EmptyHint className="p-3">Add metrics or apply a preset to see indicator metadata.</EmptyHint>
          )}
        </div>
      </div>
    </div>
  )
}
