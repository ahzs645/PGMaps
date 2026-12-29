import { useMemo, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  equationGroups,
  formatShare,
  overlapFor,
  setGroupWeight,
  termShareText,
  type EquationGroup,
  type EquationModel,
  type EquationTerm,
} from '../lib/equationModel'
import type { MetricAvailability } from '../lib/metrics'
import type { ScoreDataSource, ScoreMethodSettings, ScoreMetricKey } from '../types'
import { getCategoryTone } from './scoreBuilderPanelUtils'
import { EquationNotes } from './EquationNotes'
import { DirectionControl, GroupWeightControl, InactiveTermNotice, TermEditor, WeightControl } from './WeightRow'

/**
 * The equation as a list, in the phone sheet and the Build view: the model's groups, each term with its
 * share. `compact` rows open one at a time to be edited; otherwise the controls sit in the row.
 */
export function EquationTerms({
  model,
  methodSettings,
  onMethodSettingsChange,
  unavailableTerms,
  onEnableDataSource,
  onWeightChange,
  onFocusMetric,
  compact,
  className,
}: {
  model: EquationModel
  methodSettings: ScoreMethodSettings
  onMethodSettingsChange: (settings: ScoreMethodSettings) => void
  unavailableTerms: Map<ScoreMetricKey, MetricAvailability>
  onEnableDataSource: (source: ScoreDataSource) => void
  onWeightChange: (metric: ScoreMetricKey, value: number) => void
  onFocusMetric?: (metric: ScoreMetricKey) => void
  compact: boolean
  className?: string
}) {
  const [openKey, setOpenKey] = useState<ScoreMetricKey | null>(null)
  const groups = useMemo(() => equationGroups(model), [model])
  const largestShare = Math.max(0, ...groups.flatMap((group) => group.terms.map((term) => term.share ?? 0)))

  const row = (term: EquationTerm, group: EquationGroup | null) => {
    const key = term.metric.key
    const unavailable = unavailableTerms.get(key) ?? null
    const rowProps = {
      term,
      group,
      note: overlapFor(model, key)?.note ?? null,
      inactive: Boolean(unavailable && unavailable.reason !== 'partOff') || !term.effect.counted,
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
  }

  // Headings and rows are siblings in one list, so a flipped term moves to its new group and stays open.
  return (
    <div className={cn('space-y-1.5', className)}>
      {/* The rows carry their own notices for data that is off. */}
      <EquationNotes model={model} unavailable={NONE_OFF} onEnableDataSource={onEnableDataSource} />
      {model.rows.flatMap((modelRow, rowIndex) => [
        rowIndex > 0 && (
          <div key={`join-${modelRow.key}`} className="pt-2 text-xs font-semibold text-foreground">
            ×{!modelRow.label && modelRow.groups.length > 1 && ' the higher of these two'}
          </div>
        ),
        ...modelRow.groups.flatMap((group) => [
          <div
            key={`group-${group.key}`}
            data-score-builder-equation-group={group.key}
            className="space-y-1 pt-2 text-xs font-medium text-muted-foreground first:pt-0"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span>{group.description ?? group.label}</span>
              {group.share !== null && (
                <span className="tabular-nums" title={`${formatShare(group.share)} of ${group.shareOf}`}>
                  {formatShare(group.share)}
                </span>
              )}
            </div>
            <GroupWeightControl
              group={group}
              onChange={(value) => onMethodSettingsChange(setGroupWeight(methodSettings, group.weight!, value))}
            />
          </div>,
          ...group.terms.filter((term) => term.weight !== 0).map((term) => row(term, group)),
        ]),
      ])}
      {model.unused.length > 0 && (
        <div key="group-unused" className="pt-2 text-xs font-medium text-muted-foreground">
          In the recipe but not counted
        </div>
      )}
      {model.unused.map((term) => row(term, null))}
    </div>
  )
}

const NONE_OFF: ReadonlyMap<ScoreMetricKey, MetricAvailability> = new Map()

interface RowProps {
  term: EquationTerm
  /** `null` where the method leaves the term out. */
  group: EquationGroup | null
  /** What the term counts twice, if anything. */
  note: string | null
  /** In the equation but adding nothing: its source is off or it does not cover the study area. */
  inactive: boolean
  onChange: (value: number) => void
  onRemove: () => void
}

function CompactRow({
  term,
  group,
  note,
  inactive,
  onChange,
  onRemove,
  largestShare,
  open,
  onToggle,
}: RowProps & { largestShare: number; open: boolean; onToggle: () => void }) {
  const { metric, weight, effect, share } = term
  const shareText = termShareText(group, term)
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
        aria-label={`Edit ${metric.label}${shareText ? `, ${shareText}` : ''}`}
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
        <div className="space-y-2 px-3 pb-2 pt-1">
          {note && <p className="text-xs text-muted-foreground">{note}</p>}
          <TermEditor metric={metric} weight={weight} effect={effect} onChange={onChange} onRemove={onRemove} />
        </div>
      )}
    </div>
  )
}

function WideRow({ term, group, note, inactive, onChange, onRemove }: RowProps) {
  const { metric, weight, effect, share } = term
  return (
    <div
      title={[`${metric.label}: ${effect.summary}`, termShareText(group, term), note].filter(Boolean).join('. ')}
      className={cn(
        'flex items-center gap-3 rounded-md border border-border px-2 py-1.5',
        inactive && 'border-dashed opacity-60',
      )}
    >
      <span className={cn('h-2 w-2 shrink-0 rounded-full', getCategoryTone(metric.category))} aria-hidden="true" />
      <span className="w-40 shrink-0 text-xs font-medium leading-tight text-foreground">{metric.label}</span>
      {effect.usesWeight ? (
        <WeightControl metric={metric} weight={weight} onChange={onChange} className="flex-1" />
      ) : (
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{effect.summary}</span>
      )}
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {share === null ? '–' : formatShare(share)}
      </span>
      {effect.usesSign && (
        <DirectionControl metric={metric} weight={weight} effect={effect} onChange={onChange} className="shrink-0" />
      )}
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
