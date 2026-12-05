import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { CalculationFormula } from '@/components/ui/calculation-results'
import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp, Info, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { BoundarySource } from '@/maps/airquality'
import type {
  ScoreDataSource,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMetricWeightMap,
  ScoreMethodSettings,
} from '../types'
import { getUnavailableWeightedMetrics, type MetricAvailability } from '../lib/metrics'
import { equationTermEffect, type TermEffect } from '../lib/termEffect'
import { MetricPickerDialog } from './MetricLibrary'
import { CompactWeightRow } from './WeightRow'
import { getCategoryTone, getDefaultMetricWeight } from './scoreBuilderPanelUtils'

interface ScoreBuilderEquationBarProps {
  weights: ScoreMetricWeightMap
  boundarySource: BoundarySource
  equationPreview: string
  methodSettings: ScoreMethodSettings
  metrics: ScoreMetricDefinition[]
  enabledDataSources: ScoreDataSource[]
  onEnableDataSource: (source: ScoreDataSource) => void
  onWeightChange: (metric: ScoreMetricKey, value: number) => void
  onAddMetric: (metric: ScoreMetricKey, value: number) => void
}

/**
 * The desktop equation editor floating over the map: one chip per active term.
 * Clicking a chip opens its weight editor, so the equation is tuned in place
 * rather than in a separate panel. Lens, undo/redo, and export live in the header.
 */
export function ScoreBuilderEquationBar({
  weights,
  boundarySource,
  equationPreview,
  methodSettings,
  metrics,
  enabledDataSources,
  onEnableDataSource,
  onWeightChange,
  onAddMetric,
}: ScoreBuilderEquationBarProps) {
  const [metricDialogOpen, setMetricDialogOpen] = useState(false)
  const [formulaOpen, setFormulaOpen] = useState(false)
  const [equationOpen, setEquationOpen] = useState(true)
  const [editingMetricState, setEditingMetric] = useState<ScoreMetricKey | null>(null)
  // A removed term has no popover to keep open.
  const editingMetric = editingMetricState && weights[editingMetricState] !== 0 ? editingMetricState : null

  const activeTerms = useMemo(() => metrics.filter((metric) => weights[metric.key] !== 0), [metrics, weights])
  // Terms that are in the equation but contributing nothing — either their data source
  // is switched off or the metric does not populate on the active study area.
  const unavailableTerms = useMemo(
    () => getUnavailableWeightedMetrics(metrics, weights, enabledDataSources, boundarySource),
    [boundarySource, enabledDataSources, metrics, weights],
  )
  const totalAbsoluteWeight = useMemo(
    () => activeTerms.reduce((sum, metric) => sum + Math.abs(weights[metric.key]), 0),
    [activeTerms, weights],
  )
  // Every method draws the same chips, but not every method reads a term's sign or
  // weight; each chip says what its term does under the chosen one.
  const termEffects = useMemo(
    () =>
      new Map(
        activeTerms.map((metric) => [
          metric.key,
          equationTermEffect(methodSettings.aggregation, metric, weights[metric.key]),
        ]),
      ),
    [activeTerms, methodSettings.aggregation, weights],
  )
  // A share is of the weight that reaches the score, so it is only shown where size counts.
  const countedWeight = useMemo(
    () =>
      activeTerms.reduce((sum, metric) => {
        const effect = termEffects.get(metric.key)
        return effect?.counted && effect.usesWeight ? sum + Math.abs(weights[metric.key]) : sum
      }, 0),
    [activeTerms, termEffects, weights],
  )
  const isHealthyPlanMode = methodSettings.aggregation === 'healthyPlanPairwisePriority'
  const healthyPlanDemographicMetric = useMemo(
    () => metrics.find((metric) => metric.key === methodSettings.healthyPlanPriority.demographicMetric),
    [methodSettings.healthyPlanPriority.demographicMetric, metrics],
  )
  const healthyPlanEnvironmentMetric = useMemo(
    () => metrics.find((metric) => metric.key === methodSettings.healthyPlanPriority.environmentMetric),
    [methodSettings.healthyPlanPriority.environmentMetric, metrics],
  )
  const formulaText = isHealthyPlanMode
    ? `// for each region: ${equationPreview} // non-priority areas render transparent`
    : `// for each region: ${equationPreview} // normalized to 0-100`

  return (
    <div className="shrink-0 border-b border-border bg-background/96 px-4 py-2 shadow-sm backdrop-blur">
      <div
        className="rounded-xl border border-border bg-card px-3 py-2 shadow-sm"
        data-score-builder-results-preview="true"
      >
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="font-mono text-base font-semibold italic text-foreground">Score</span>
            <span className="font-mono text-sm text-muted-foreground">=</span>

            {!equationOpen && (
              <span className="text-xs text-muted-foreground">
                {isHealthyPlanMode
                  ? 'pairwise priority screen'
                  : `${activeTerms.length} term${activeTerms.length === 1 ? '' : 's'}`}
              </span>
            )}

            {equationOpen && isHealthyPlanMode && (
              <>
                <span className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/35 dark:text-amber-100">
                  vulnerability decile &gt; 5 and environment benefit decile &lt; 6
                </span>
                <span className="rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
                  {healthyPlanDemographicMetric?.shortLabel ?? 'Vulnerability metric'} vs{' '}
                  {healthyPlanEnvironmentMetric?.shortLabel ?? 'environment metric'}
                </span>
              </>
            )}

            {equationOpen && activeTerms.length === 0 && !isHealthyPlanMode && (
              <span className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                Add a metric to start scoring.
              </span>
            )}

            {equationOpen &&
              !isHealthyPlanMode &&
              activeTerms.map((metric, index) => (
                <EquationChip
                  key={metric.key}
                  metric={metric}
                  weight={weights[metric.key]}
                  effect={termEffects.get(metric.key)!}
                  share={countedWeight > 0 ? Math.abs(weights[metric.key]) / countedWeight : 0}
                  totalAbsoluteWeight={totalAbsoluteWeight}
                  unavailable={unavailableTerms.get(metric.key) ?? null}
                  leading={index > 0}
                  editing={editingMetric === metric.key}
                  onEdit={() => setEditingMetric((current) => (current === metric.key ? null : metric.key))}
                  onCloseEdit={() => setEditingMetric(null)}
                  onWeightChange={(value) => onWeightChange(metric.key, value)}
                  onRemove={() => onWeightChange(metric.key, 0)}
                  onEnableDataSource={onEnableDataSource}
                />
              ))}

            {equationOpen && !isHealthyPlanMode && (
              <button
                type="button"
                onClick={() => setMetricDialogOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-input bg-background px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-cyan-400 hover:text-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
                Add metric
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!isHealthyPlanMode && activeTerms.length === 0}
              title={
                isHealthyPlanMode || activeTerms.length > 0 ? formulaText : 'Add a metric before viewing the formula.'
              }
              aria-expanded={formulaOpen}
              aria-label="Equation details"
              onClick={() => setFormulaOpen((current) => !current)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-input bg-background text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Info className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-expanded={equationOpen}
              aria-label={equationOpen ? 'Hide equation' : 'Show equation'}
              title={equationOpen ? 'Hide equation' : 'Show equation'}
              onClick={() => setEquationOpen((current) => !current)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-input bg-background text-muted-foreground transition-colors hover:text-foreground"
            >
              {equationOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {(isHealthyPlanMode || activeTerms.length > 0) && formulaOpen && equationOpen && (
          <div className="mt-2">
            <CalculationFormula expression={formulaText} copyText={equationPreview} />
          </div>
        )}
      </div>

      <MetricPickerDialog
        open={metricDialogOpen}
        onOpenChange={setMetricDialogOpen}
        weights={weights}
        metrics={metrics}
        boundarySource={boundarySource}
        description="Choose one metric to add to the top equation."
        onPick={(metric) => onAddMetric(metric, getDefaultMetricWeight(metric))}
      />
    </div>
  )
}

function EquationChip({
  metric,
  weight,
  effect,
  share,
  totalAbsoluteWeight,
  unavailable,
  leading,
  editing,
  onEdit,
  onCloseEdit,
  onWeightChange,
  onRemove,
  onEnableDataSource,
}: {
  metric: ScoreMetricDefinition
  weight: number
  effect: TermEffect
  share: number
  totalAbsoluteWeight: number
  unavailable: MetricAvailability | null
  leading: boolean
  editing: boolean
  onEdit: () => void
  onCloseEdit: () => void
  onWeightChange: (value: number) => void
  onRemove: () => void
  onEnableDataSource: (source: ScoreDataSource) => void
}) {
  // The chip shows the direction the method really applies: the sign where it is
  // read, the metric's own direction where the method fixes it, nothing otherwise.
  const isNegative = effect.usesSign ? weight < 0 : effect.raises === -1
  const signShown = effect.usesSign || effect.raises !== null
  const showShare = effect.counted && effect.usesWeight
  const muted = !effect.counted
  const chipRef = useRef<HTMLDivElement>(null)
  const [popoverScope, setPopoverScope] = useState<Record<string, string>>({})

  return (
    <div className="relative flex items-center gap-2">
      {leading && <span className="text-muted-foreground">+</span>}
      <div
        ref={chipRef}
        data-score-builder-equation-term={metric.key}
        data-score-builder-term-inactive={unavailable ? 'true' : undefined}
        title={
          unavailable
            ? `${metric.label} — ${unavailable.message}`
            : showShare
              ? `${metric.label} — ${(share * 100).toFixed(0)}% of the weight that counts · ${effect.summary}`
              : `${metric.label} — ${effect.summary}`
        }
        className={cn(
          'inline-flex items-stretch overflow-hidden rounded-lg border bg-background text-xs shadow-sm',
          editing && 'ring-2 ring-cyan-500/60',
          muted && 'opacity-60',
          unavailable
            ? 'border-dashed border-amber-400 dark:border-amber-800'
            : muted || !signShown
              ? 'border-border'
              : isNegative
                ? 'border-orange-300 dark:border-orange-900/70'
                : 'border-emerald-300 dark:border-emerald-900/70',
        )}
      >
        <button
          type="button"
          title={effect.usesSign ? 'Flip direction' : effect.signReason}
          aria-label={`Flip direction for ${metric.shortLabel}`}
          disabled={!effect.usesSign}
          onClick={() => onWeightChange(weight === 0 ? getDefaultMetricWeight(metric.key) : -weight)}
          className={cn(
            'flex w-7 items-center justify-center font-mono text-base font-bold transition-colors disabled:cursor-not-allowed',
            !signShown
              ? 'bg-muted text-muted-foreground'
              : isNegative
                ? 'bg-orange-100 text-orange-800 enabled:hover:bg-orange-200 dark:bg-orange-950/40 dark:text-orange-200'
                : 'bg-emerald-100 text-emerald-800 enabled:hover:bg-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200',
          )}
        >
          {!signShown ? '·' : isNegative ? '−' : '+'}
        </button>
        <button
          type="button"
          data-score-builder-term-label={metric.key}
          aria-expanded={editing}
          aria-label={`Edit weight for ${metric.shortLabel}`}
          onClick={() => {
            setPopoverScope(workspaceScope(chipRef.current))
            onEdit()
          }}
          className="flex items-center gap-1.5 border-l border-border px-2 py-1.5 text-left transition-colors hover:bg-muted"
        >
          <span className={cn('h-2 w-2 rounded-sm', getCategoryTone(metric.category))} />
          <span
            className={cn(
              'max-w-[10rem] truncate font-medium text-foreground',
              unavailable && 'text-muted-foreground line-through',
            )}
          >
            {metric.shortLabel}
          </span>
          {showShare && <span className="tabular-nums text-muted-foreground">{(share * 100).toFixed(0)}%</span>}
        </button>
        {unavailable?.source ? (
          <button
            type="button"
            data-score-builder-enable-source={unavailable.source}
            title={`${unavailable.message} Click to turn its data source back on.`}
            aria-label={`Turn on the data source for ${metric.label}`}
            onClick={() => onEnableDataSource(unavailable.source!)}
            className="inline-flex items-center gap-1 border-l border-border bg-amber-50 px-2 font-medium text-amber-900 transition-colors hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-100 dark:hover:bg-amber-950/70"
          >
            <AlertTriangle className="h-3 w-3" />
            Turn on
          </button>
        ) : (
          unavailable && (
            <span
              title={unavailable.message}
              className="inline-flex items-center border-l border-border bg-amber-50 px-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <AlertTriangle className="h-3 w-3" />
            </span>
          )
        )}
        <button
          type="button"
          title="Remove metric"
          aria-label={`Remove ${metric.shortLabel}`}
          onClick={onRemove}
          className="border-l border-border px-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      {/* The shared floating panel: portalled and fixed, so the map below the bar cannot cover or clip it. */}
      <AnchoredPopover
        anchorRef={chipRef}
        open={editing}
        onClose={onCloseEdit}
        role="dialog"
        ariaLabel={`${metric.shortLabel} weight`}
        width={352}
        className="max-w-[calc(100vw-2rem)] rounded-lg p-2"
      >
        {/* The portal leaves the workspace; carry its desktop/mobile scope so the row's `workspace-*` sizes hold. */}
        <div data-score-builder-weight-popover={metric.key} {...popoverScope}>
          <div className="mb-1.5 px-1 text-xs text-muted-foreground">{metric.label}</div>
          <CompactWeightRow
            metric={metric}
            value={weight}
            totalAbsoluteWeight={totalAbsoluteWeight}
            unavailable={unavailable}
            onEnableDataSource={onEnableDataSource}
            onChange={onWeightChange}
          />
        </div>
      </AnchoredPopover>
    </div>
  )
}

/**
 * `className` and `data-workspace-*` attributes for a portalled panel, copied from the toolkit workspace
 * around `anchor`. The toolkit's `workspace-desktop:` variants are scoped to that ancestor, so content
 * rendered in `document.body` would otherwise fall back to its phone layout.
 */
function workspaceScope(anchor: HTMLElement | null): Record<string, string> {
  const workspace = anchor?.closest<HTMLElement>('.geo-toolkit')
  if (!workspace) return {}
  const scope: Record<string, string> = { className: 'geo-toolkit' }
  for (const { name, value } of Array.from(workspace.attributes))
    if (name.startsWith('data-workspace-')) scope[name] = value
  return scope
}
