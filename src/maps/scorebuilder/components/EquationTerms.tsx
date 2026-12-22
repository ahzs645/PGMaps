import { useMemo, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { groupEquationTerms, type EquationTerm } from '../lib/equationGroups'
import type { MetricAvailability } from '../lib/metrics'
import type {
  ScoreAggregationMethod,
  ScoreDataSource,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMetricWeightMap,
} from '../types'
import { getCategoryTone } from './scoreBuilderPanelUtils'
import { DirectionControl, InactiveTermNotice, TermEditor, WeightControl } from './WeightRow'

const formatShare = (share: number) => `${Math.round(share * 100)}%`

/**
 * The equation as a list, in the phone sheet and the Build view: terms grouped by which way they
 * raise the score, each with its share. `compact` rows open one at a time to be edited; otherwise
 * the controls sit in the row.
 */
export function EquationTerms({
  metrics,
  weights,
  aggregation,
  unavailableTerms,
  onEnableDataSource,
  onWeightChange,
  onFocusMetric,
  compact,
  className,
}: {
  metrics: ScoreMetricDefinition[]
  weights: ScoreMetricWeightMap
  aggregation: ScoreAggregationMethod
  unavailableTerms: Map<ScoreMetricKey, MetricAvailability>
  onEnableDataSource: (source: ScoreDataSource) => void
  onWeightChange: (metric: ScoreMetricKey, value: number) => void
  onFocusMetric?: (metric: ScoreMetricKey) => void
  compact: boolean
  className?: string
}) {
  const [openKey, setOpenKey] = useState<ScoreMetricKey | null>(null)
  const groups = useMemo(() => groupEquationTerms(metrics, weights, aggregation), [metrics, weights, aggregation])
  const largestShare = Math.max(0, ...groups.flatMap((group) => group.terms.map((term) => term.share ?? 0)))

  // Headings and rows are siblings in one list, so a flipped term moves to its new group and stays open.
  return (
    <div className={cn('space-y-1.5', className)}>
      {groups.flatMap((group) => [
        <div
          key={`group-${group.key}`}
          data-score-builder-equation-group={group.key}
          className="flex items-baseline justify-between gap-3 pt-2 text-xs font-medium text-muted-foreground first:pt-0"
        >
          <span>{group.label}</span>
          {group.share !== null && <span className="tabular-nums">{formatShare(group.share)}</span>}
        </div>,
        ...group.terms.map((term) => {
          const key = term.metric.key
          const unavailable = unavailableTerms.get(key) ?? null
          const rowProps = {
            term,
            inactive: Boolean(unavailable),
            onChange: (value: number) => onWeightChange(key, value),
            onRemove: () => onWeightChange(key, 0),
          }
          return (
            <div
              key={key}
              data-score-builder-weight-row={key}
              onPointerEnter={() => onFocusMetric?.(key)}
              onFocus={() => onFocusMetric?.(key)}
            >
              {unavailable && (
                <InactiveTermNotice
                  metric={term.metric}
                  unavailable={unavailable}
                  onEnableDataSource={onEnableDataSource}
                  className="mb-1"
                />
              )}
              {compact ? (
                <CompactRow
                  {...rowProps}
                  largestShare={largestShare}
                  open={openKey === key}
                  onToggle={() => setOpenKey((current) => (current === key ? null : key))}
                />
              ) : (
                <WideRow {...rowProps} />
              )}
            </div>
          )
        }),
      ])}
    </div>
  )
}

interface RowProps {
  term: EquationTerm
  /** In the equation but adding nothing: its source is off or it does not cover the study area. */
  inactive: boolean
  onChange: (value: number) => void
  onRemove: () => void
}

function CompactRow({
  term: { metric, weight, effect, share },
  inactive,
  onChange,
  onRemove,
  largestShare,
  open,
  onToggle,
}: RowProps & { largestShare: number; open: boolean; onToggle: () => void }) {
  return (
    <div
      className={cn(
        'rounded-md border border-border',
        open && 'border-cyan-500',
        inactive && 'border-dashed opacity-60',
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`Edit ${metric.label}${share === null ? '' : `, ${formatShare(share)} of the score`}`}
        data-score-builder-weight-value={metric.key}
        className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 py-2 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-tight text-foreground">{metric.label}</span>
          {share !== null && (
            <span aria-hidden="true" className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted">
              <span
                className={cn('block h-full rounded-full', getCategoryTone(metric.category))}
                style={{ width: `${largestShare > 0 ? (share / largestShare) * 100 : 0}%` }}
              />
            </span>
          )}
        </span>
        {share !== null && (
          <span className="w-9 shrink-0 text-right text-sm font-medium tabular-nums text-foreground">
            {formatShare(share)}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div className="px-3 pb-2 pt-1">
          <TermEditor metric={metric} weight={weight} effect={effect} onChange={onChange} onRemove={onRemove} />
        </div>
      )}
    </div>
  )
}

function WideRow({ term: { metric, weight, effect, share }, inactive, onChange, onRemove }: RowProps) {
  return (
    <div
      title={`${metric.label}: ${effect.summary}`}
      className={cn(
        'flex items-center gap-3 rounded-md border border-border px-2 py-1.5',
        inactive && 'border-dashed opacity-60',
      )}
    >
      <span className={cn('h-2 w-2 shrink-0 rounded-full', getCategoryTone(metric.category))} aria-hidden="true" />
      <span className="w-40 shrink-0 text-xs font-medium leading-tight text-foreground">{metric.label}</span>
      <WeightControl metric={metric} weight={weight} onChange={onChange} className="flex-1" />
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {share === null ? '–' : formatShare(share)}
      </span>
      <DirectionControl metric={metric} weight={weight} effect={effect} onChange={onChange} className="shrink-0" />
      <button
        type="button"
        onClick={onRemove}
        title="Remove metric"
        aria-label={`Remove ${metric.shortLabel}`}
        className="flex shrink-0 items-center justify-center rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
