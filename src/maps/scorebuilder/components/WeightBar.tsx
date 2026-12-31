import type { CSSProperties, ReactNode } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Check, X } from 'lucide-react'
import { HoverTip } from '@/components/ui/info-tip'
import { cn } from '@/lib/utils'
import type { MetricAvailability } from '../lib/metrics'
import {
  equationGroups,
  formatShare,
  overlapFor,
  termShareText,
  type EquationGroup,
  type EquationModel,
  type EquationTerm,
} from '../lib/equationModel'
import { directedReading, groupReading } from '../lib/termContributions'
import type { ScoredBoundaryRegion, ScoreMetricKey } from '../types'

const TONES = ['--chart-1', '--chart-2', '--chart-4', '--chart-5', '--chart-3']
const toneStyle = (index: number) => ({ '--tone': `hsl(var(${TONES[index % TONES.length]}))` }) as CSSProperties

interface WeightBarProps {
  model: EquationModel
  selectedKey?: ScoreMetricKey | null
  /** Without it the bar is a picture: the blocks are not buttons. */
  onSelect?: (key: ScoreMetricKey) => void
  /** The group shown at full width, its shares counted within it. */
  openGroup?: string | null
  onOpenGroup?: (key: string | null) => void
  /** Fills each block by how high this area sits on the metric, in the direction that raises the score. */
  region?: ScoredBoundaryRegion | null
  /** Terms that add nothing here: their data is off, or does not cover the study area. */
  unavailable?: ReadonlyMap<ScoreMetricKey, MetricAvailability>
  className?: string
}

/**
 * The equation drawn as what it is made of: a block per metric, as wide as its part of the score, under the
 * group it belongs to. Every shape a method can have (`equationModel.ts`) is drawn here, so the map's bar, the
 * Build view and an area's explanation look and count alike.
 */
export function WeightBar({ model, className, ...props }: WeightBarProps) {
  if (model.layout === 'checklist') return <Checklist model={model} className={className} {...props} />
  if (model.layout === 'pair') return <Pair model={model} className={className} {...props} />
  const order = equationGroups(model).map((group) => group.key)
  return (
    <div className={cn('space-y-1', className)} data-score-builder-weight-bar={model.layout}>
      {model.rows.map((row, index) => (
        <div key={row.key}>
          {index > 0 && (
            <div className="flex items-baseline gap-2 pb-0.5 text-xs text-muted-foreground">
              <span className="text-sm font-semibold text-foreground">×</span>
              {row.label ?? (row.groups.length > 1 ? 'the higher of these two' : null)}
            </div>
          )}
          {index === 0 && row.label && <div className="pb-0.5 text-xs text-muted-foreground">{row.label}</div>}
          <GroupRow model={model} groups={row.groups} order={order} {...props} />
        </div>
      ))}
    </div>
  )
}

function GroupRow({
  model,
  groups,
  order,
  openGroup = null,
  onOpenGroup,
  region,
  ...props
}: Omit<WeightBarProps, 'className'> & { groups: EquationGroup[]; order: string[] }) {
  const open = groups.some((group) => group.key === openGroup) ? openGroup : null
  // Two groups that each fill their own 100% are a choice, not parts of one row.
  const either = model.layout === 'higherOf' && groups.length > 1
  const readings = region
    ? groups.map((group) => groupReading(group, (key) => region.normalizedMetrics[key]) ?? 0)
    : null
  return (
    <div className="flex gap-1">
      {groups.map((group, index) => {
        const isOpen = open === group.key
        const shut = open !== null && !isOpen
        const loses = either && readings !== null && readings[index] < Math.max(...readings)
        const grow = isOpen ? 1 : either ? 1 : Math.max(group.share ?? 0, 0.02) * 100
        return (
          <div key={group.key} className="contents">
            {either && index > 0 && !open && (
              <span className="self-center pt-5 text-xs font-medium text-muted-foreground">or</span>
            )}
            <div
              className={cn(
                'min-w-0 motion-safe:transition-[flex-grow] motion-safe:duration-200',
                loses && 'opacity-50',
              )}
              style={{ ...toneStyle(order.indexOf(group.key)), flex: shut ? '0 0 1.75rem' : `${grow} 1 0` }}
              data-score-builder-group={group.key}
            >
              <GroupCaption
                group={group}
                whole={groups.length === 1 || either}
                hidden={shut}
                open={isOpen}
                note={loses ? 'the lower one here, so not counted' : undefined}
                onOpen={onOpenGroup && groups.length > 1 ? () => onOpenGroup(isOpen ? null : group.key) : undefined}
              />
              <div className="flex h-16 gap-px">
                {shut ? (
                  <button
                    type="button"
                    title={group.label}
                    aria-label={`Open ${group.label}`}
                    onClick={() => onOpenGroup?.(group.key)}
                    className="w-full border-t-[3px] border-[var(--tone)] bg-[color-mix(in_oklab,var(--tone)_22%,hsl(var(--card)))] transition-colors hover:bg-[color-mix(in_oklab,var(--tone)_36%,hsl(var(--card)))]"
                  />
                ) : (
                  group.terms.map((term) => (
                    <TermBlock
                      key={term.metric.key}
                      model={model}
                      group={group}
                      term={term}
                      open={isOpen}
                      region={region}
                      {...props}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function GroupCaption({
  group,
  whole,
  hidden,
  open,
  note,
  onOpen,
}: {
  group: EquationGroup
  whole: boolean
  hidden: boolean
  open: boolean
  note?: string
  onOpen?: () => void
}) {
  const Direction = group.key === 'higher' ? ArrowUp : group.key === 'lower' ? ArrowDown : null
  const content = (
    <>
      {!whole && group.share !== null && (
        <span className="mr-1 font-semibold tabular-nums text-foreground">{formatShare(group.share)}</span>
      )}
      {Direction && <Direction className="mr-0.5 inline h-3 w-3" aria-hidden="true" />}
      {group.label}
      {note && `, ${note}`}
    </>
  )
  const className = cn('block w-full truncate pb-1 text-left text-xs text-muted-foreground', hidden && 'invisible')
  const title = group.description ?? group.label
  return onOpen ? (
    <button
      type="button"
      title={title}
      aria-expanded={open}
      onClick={onOpen}
      className={cn(className, 'underline-offset-2 hover:text-foreground hover:underline', open && 'underline')}
    >
      {content}
    </button>
  ) : (
    <span title={title} className={className}>
      {content}
    </span>
  )
}

/** Digits wide a block must be to hold a name on three lines, a long word hyphenated over two of them. */
const nameWidth = (name: string) => Math.max(6, Math.ceil(name.length * 0.36))

/**
 * Hides its content, whole, when the block is narrower than `digits`: half a name says less than none. The
 * padding belongs to the block, because an element's own padding would still show at no width.
 */
const hiddenBelow = (digits: number): CSSProperties => ({ maxWidth: `calc((100cqw - ${digits}ch) * 999)` })

function TermBlock({
  model,
  group,
  term,
  open,
  region,
  selectedKey,
  onSelect,
  unavailable,
}: Omit<WeightBarProps, 'openGroup' | 'onOpenGroup' | 'className'> & {
  group: EquationGroup
  term: EquationTerm
  open: boolean
}) {
  const { metric, effect } = term
  const selected = selectedKey === metric.key
  const related = Boolean(selectedKey && overlapFor(model, selectedKey)?.keys.has(metric.key))
  const problem = unavailable?.get(metric.key)
  const inactive = Boolean(problem && problem.reason !== 'partOff')
  const missing = region?.bcEnviroScreen?.missingIndicators.includes(metric.key) ?? false
  const reading = region && !missing ? directedReading(term, region.normalizedMetrics[metric.key] ?? 0) : null
  const share = open ? term.shareOfGroup : term.share
  // The two directions of a weighted average are its groups, so the arrow would say it twice.
  const lower = effect.raises === -1 && group.key !== 'lower'
  const description = [
    metric.label,
    termShareText(group, term),
    effect.raises === -1 ? 'lower raises the score' : null,
    reading === null ? null : `this area reads ${Math.round(reading * 100)} of 100`,
    missing ? 'no data for this area' : null,
    problem?.message ?? null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <Block
      onSelect={onSelect && (() => onSelect(metric.key))}
      pressed={selected}
      description={description}
      metricKey={metric.key}
      inactive={inactive}
      className={cn(
        'relative flex min-w-1 flex-col justify-between overflow-hidden border-t-[3px] border-[var(--tone)] px-1 text-left text-xs leading-tight text-foreground [container-type:inline-size]',
        region
          ? 'bg-[color-mix(in_oklab,var(--tone)_10%,hsl(var(--card)))]'
          : 'bg-[color-mix(in_oklab,var(--tone)_22%,hsl(var(--card)))]',
        inactive && 'border-dashed opacity-50',
      )}
      style={{ flex: `${Math.max(term.shareOfGroup ?? 1, 0.001) * 100} 1 0`, minWidth: open ? '3.25rem' : undefined }}
    >
      {reading !== null && (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 bg-[color-mix(in_oklab,var(--tone)_50%,hsl(var(--card)))]"
          style={{ height: `${reading * 100}%` }}
        />
      )}
      <span
        className="relative line-clamp-3 shrink-0 hyphens-auto pt-0.5 [overflow-wrap:anywhere]"
        style={hiddenBelow(nameWidth(metric.shortLabel))}
      >
        {inactive && <AlertTriangle className="mr-0.5 inline h-3 w-3" aria-hidden="true" />}
        {lower && <ArrowDown className="inline h-3 w-3" aria-hidden="true" />}
        {metric.shortLabel}
      </span>
      {share !== null && effect.usesWeight && (
        <span
          className="relative shrink-0 overflow-hidden whitespace-nowrap pb-0.5 tabular-nums"
          style={hiddenBelow(3.5)}
        >
          {formatShare(share)}
        </span>
      )}
      {/* Last, so the fill does not paint over it. */}
      {(selected || related) && (
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0',
            selected ? 'border-2 border-foreground/70' : 'border border-dashed border-foreground',
          )}
        />
      )}
    </Block>
  )
}

function Block({
  onSelect,
  pressed,
  description,
  metricKey,
  inactive,
  children,
  ...rest
}: {
  onSelect?: () => void
  pressed: boolean
  description: string
  metricKey: ScoreMetricKey
  inactive?: boolean
  children: ReactNode
  className?: string
  style?: CSSProperties
}) {
  const shared = {
    ...rest,
    'data-score-builder-equation-term': metricKey,
    'data-score-builder-term-inactive': inactive ? 'true' : undefined,
  }
  // The tip also names a block too narrow to hold its name.
  return (
    <HoverTip content={description}>
      {onSelect ? (
        <button type="button" {...shared} aria-label={description} aria-pressed={pressed} onClick={onSelect}>
          {children}
        </button>
      ) : (
        <div {...shared}>
          <span className="sr-only">{description}</span>
          {children}
        </div>
      )}
    </HoverTip>
  )
}

/** Access threshold: each metric passes or it does not. */
function Checklist({ model, selectedKey, onSelect, region, unavailable, className }: WeightBarProps) {
  return (
    <div
      className={cn('flex flex-wrap gap-1.5', className)}
      data-score-builder-weight-bar="checklist"
      style={toneStyle(0)}
    >
      {equationGroups(model)
        .flatMap((group) => group.terms)
        .map(({ metric }) => {
          const problem = unavailable?.get(metric.key)
          const inactive = Boolean(problem && problem.reason !== 'partOff')
          const passed = region ? (region.contributions[metric.key] ?? 0) > 0 : null
          const result = passed === null ? null : passed ? 'passes here' : 'does not pass here'
          return (
            <Block
              key={metric.key}
              onSelect={onSelect && (() => onSelect(metric.key))}
              pressed={selectedKey === metric.key}
              description={[metric.label, result, problem?.message ?? null].filter(Boolean).join(', ')}
              metricKey={metric.key}
              inactive={inactive}
              className={cn(
                'inline-flex items-center gap-1 border border-t-[3px] border-border border-t-[var(--tone)] px-2 py-1.5 text-xs text-foreground',
                passed === false
                  ? 'bg-card text-muted-foreground'
                  : 'bg-[color-mix(in_oklab,var(--tone)_16%,hsl(var(--card)))]',
                inactive && 'border-dashed opacity-50',
                selectedKey === metric.key && 'outline outline-2 -outline-offset-2 outline-foreground/70',
              )}
            >
              {passed !== null && (passed ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />)}
              {metric.shortLabel}
            </Block>
          )
        })}
    </div>
  )
}

/** The pairwise priority: two metrics, each in ten steps, and the half of each that counts. */
function Pair({ model, region, className }: WeightBarProps) {
  const groups = equationGroups(model)
  const ranks = region?.healthyPlanPriority
  return (
    <div
      className={cn('grid grid-cols-1 items-center gap-x-4 gap-y-2 sm:grid-cols-[1fr_auto_1fr]', className)}
      data-score-builder-weight-bar="pair"
    >
      {groups.map(({ key, terms: [term] }, index) => {
        // The place side is ranked by benefit, so its worse half is always the low one.
        const people = key === 'people'
        const rank = people ? ranks?.demographicRank : ranks?.environmentRank
        const { metric } = term
        return (
          <div key={key} className="contents">
            {index > 0 && <span className="text-xs font-semibold text-foreground">and</span>}
            <div style={toneStyle(index)} data-score-builder-equation-term={metric.key}>
              <div className="text-xs text-foreground">
                {metric.label}
                <span className="text-muted-foreground">
                  , {people || metric.direction === 'higherIsWorse' ? 'highest' : 'lowest'} half
                </span>
              </div>
              <div className="mt-1 flex gap-px" aria-hidden="true">
                {Array.from({ length: 10 }, (_, step) => {
                  const counts = people ? step >= 5 : step < 5
                  return (
                    <span
                      key={step}
                      className={cn(
                        'h-6 flex-1',
                        counts ? 'bg-[color-mix(in_oklab,var(--tone)_60%,hsl(var(--card)))]' : 'bg-muted',
                        rank === step + 1 && 'ring-2 ring-inset ring-foreground',
                      )}
                    />
                  )
                })}
              </div>
              <div className="mt-0.5 flex justify-between text-xs text-muted-foreground">
                <span>{people ? 'Lowest' : 'Worst'}</span>
                {rank ? <span className="text-foreground">This area: {rank} of 10</span> : null}
                <span>{people ? 'Highest' : 'Best'}</span>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
