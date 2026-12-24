import { X } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import type { TermEffect } from '../lib/termEffect'
import type { ScoreMetricDefinition } from '../types'
import type { EquationGroup } from '../lib/equationModel'
import { clampWeight } from './scoreBuilderPanelUtils'
export { InactiveTermNotice } from '@pgmaps/geo-toolkit/index-lab/WeightRow'

type TermMetric = Pick<ScoreMetricDefinition, 'key' | 'label' | 'shortLabel'>

const DIRECTION_OPTIONS = [
  { value: 'higher', label: 'Higher', title: 'Higher values raise the score' },
  { value: 'lower', label: 'Lower', title: 'Lower values raise the score' },
] as const

/** Which way a term raises the score. Shown fixed, with the reason, where the method sets it. */
export function DirectionControl({
  metric,
  weight,
  effect,
  onChange,
  className,
}: {
  metric: TermMetric
  weight: number
  effect: TermEffect
  onChange: (value: number) => void
  className?: string
}) {
  const value = (effect.usesSign ? weight < 0 : effect.raises === -1) ? 'lower' : 'higher'
  return (
    <div data-score-builder-flip={metric.key} className={className} title={effect.signReason}>
      <SegmentedControl
        value={value}
        options={DIRECTION_OPTIONS.map((option) => ({
          ...option,
          disabled: !effect.usesSign,
          title: effect.signReason ?? option.title,
        }))}
        onChange={(next) => {
          if (next !== value) onChange(-weight)
        }}
        label={`Which ${metric.shortLabel} values raise the score`}
        size="sm"
        fullWidth={false}
      />
    </div>
  )
}

/** The importance slider and its number, 1 to 100. The direction is kept. */
export function WeightControl({
  metric,
  weight,
  onChange,
  className,
}: {
  metric: TermMetric
  weight: number
  onChange: (value: number) => void
  className?: string
}) {
  const clamped = clampWeight(weight)
  const magnitude = Math.abs(clamped)
  const apply = (next: number) => {
    const bounded = Math.max(1, Math.min(100, Math.round(next)))
    onChange(clamped < 0 ? -bounded : bounded)
  }
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <Slider
        min={1}
        max={100}
        step={1}
        value={[magnitude]}
        onValueChange={([next]) => apply(next ?? magnitude)}
        aria-label={`${metric.shortLabel} importance`}
        data-score-builder-equation-slider={metric.key}
        className="min-w-0 flex-1"
      />
      <input
        type="number"
        min={1}
        max={100}
        step={1}
        value={magnitude}
        onChange={(event) => {
          const parsed = Number.parseFloat(event.target.value)
          if (Number.isFinite(parsed)) apply(parsed)
        }}
        aria-label={`${metric.shortLabel} weight`}
        data-score-builder-equation-number={metric.key}
        className="w-12 shrink-0 rounded border border-input bg-background px-1 py-0.5 text-right text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-cyan-500 touch:h-10 touch:w-14 touch:py-0 touch:text-sm"
      />
    </div>
  )
}

/** A group's own weight, where the method gives its groups one. */
export function GroupWeightControl({
  group,
  onChange,
  className,
}: {
  group: EquationGroup
  onChange: (value: number) => void
  className?: string
}) {
  if (!group.weight) return null
  const { value, max, step } = group.weight
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)} data-score-builder-group-weight={group.key}>
      <Slider
        min={0}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => onChange(next ?? value)}
        aria-label={`${group.label} group importance`}
        className="min-w-0 flex-1"
      />
      <input
        type="number"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(event) => {
          const parsed = Number.parseFloat(event.target.value)
          if (Number.isFinite(parsed)) onChange(parsed)
        }}
        aria-label={`${group.label} group weight`}
        className="w-14 shrink-0 rounded border border-input bg-background px-1 py-0.5 text-right text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring touch:h-10 touch:py-0 touch:text-sm"
      />
    </div>
  )
}

/** One term's direction and weight with their labels: the open row of a phone's list. */
export function TermEditor({
  metric,
  weight,
  effect,
  onChange,
  onRemove,
}: {
  metric: TermMetric
  weight: number
  effect: TermEffect
  onChange: (value: number) => void
  onRemove?: () => void
}) {
  return (
    <div className="space-y-2 text-xs text-muted-foreground">
      {effect.usesSign && (
        <div className="flex items-center justify-between gap-3">
          <span>Raises the score when</span>
          <DirectionControl metric={metric} weight={weight} effect={effect} onChange={onChange} />
        </div>
      )}
      {effect.usesWeight && (
        <div className="flex items-center gap-3">
          <span className="shrink-0">Weight</span>
          <WeightControl metric={metric} weight={weight} onChange={onChange} className="flex-1" />
        </div>
      )}
      {(!effect.usesSign || !effect.usesWeight) && <p>Under this method: {effect.summary}.</p>}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${metric.shortLabel}`}
          className="-ml-1 inline-flex items-center gap-1 rounded px-1 py-1 font-medium transition-colors hover:text-foreground touch:min-h-10"
        >
          <X className="h-3.5 w-3.5" />
          Remove metric
        </button>
      )}
    </div>
  )
}
