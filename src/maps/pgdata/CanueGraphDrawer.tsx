import { GraphKitHistogramPlot } from '@/components/ui/graphkit-histogram-plot'
import { ValueHistogram } from '@/components/ui/value-histogram'
import { canueGraphSeries } from './canue/graphSeries'
import { BarChart3, X } from 'lucide-react'
import { InlineAlert, KeyValueRows, ToggleChip } from '@/components/ui/map-panels'
import { MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import { EmptyHint } from '@/components/ui/result-list'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatNullableNumber } from './shared'
import type { CanueAggregateRow } from './canueV2Aggregates'
import type { CanueBoundaryFeatureCardData } from './canueCore'

export interface CanueGraphVariableOption {
  key: string
  label: string
}

const CANUE_GRAPH_COLORS = ['#0891b2', '#ea580c', '#16a34a', '#7c3aed']

export function CanueGraphDrawer({
  rows,
  options,
  selectedKeys,
  selectedBoundaryId,
  boundaryLevelLabel,
  loading,
  elevated,
  onToggleVariable,
  onClose,
}: {
  rows: CanueAggregateRow[]
  options: CanueGraphVariableOption[]
  selectedKeys: string[]
  selectedBoundaryId: string | null
  boundaryLevelLabel: string
  loading: boolean
  elevated?: boolean
  onToggleVariable: (key: string) => void
  onClose: () => void
}) {
  const selectedOptions = options.filter((option) => selectedKeys.includes(option.key))
  const series = selectedOptions.flatMap((option, index) => {
    const data = canueGraphSeries(rows, option.key)
    return data ? [{ ...option, ...data, color: CANUE_GRAPH_COLORS[index % CANUE_GRAPH_COLORS.length] }] : []
  })
  const selectedBoundaryName = selectedBoundaryId
    ? (rows.find((row) => row.boundaryId === selectedBoundaryId)?.boundaryName ?? null)
    : null

  return (
    <div
      className={cn(
        'absolute inset-x-3 z-20 mx-auto max-h-[50vh] max-w-5xl overflow-hidden rounded-lg border border-border bg-background/95 shadow-2xl backdrop-blur md:max-h-[22rem]',
        elevated
          ? 'bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_var(--map-timeline-height,0px)_+_var(--map-safe-bottom-offset,0px)_+_0.75rem)] md:bottom-[calc(var(--map-timeline-height,0px)_+_1.5rem)]'
          : 'bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_var(--map-safe-bottom-offset,0px)_+_0.75rem)] md:bottom-6',
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b border-border px-3 py-2.5 md:px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 shrink-0 text-cyan-600" />
            <h3 className="truncate text-sm font-semibold text-foreground">CANUE graphs</h3>
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {formatNumber(rows.length)} {boundaryLevelLabel} areas
            {selectedBoundaryName ? ` | selected: ${selectedBoundaryName}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground hover:text-foreground touch:h-9 touch:w-9"
          aria-label="Close CANUE graphs"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="grid max-h-[calc(50vh-3.25rem)] min-h-0 grid-cols-1 overflow-y-auto md:max-h-[18.5rem] md:grid-cols-[16rem_1fr] md:overflow-hidden">
        <div className="border-b border-border p-3 md:border-b-0 md:border-r md:p-4">
          <div className="mb-2 text-xs font-medium text-foreground">Variables</div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 md:max-h-56 md:flex-col md:overflow-y-auto md:pb-0">
            {options.slice(0, 60).map((option) => (
              <ToggleChip
                key={option.key}
                active={selectedKeys.includes(option.key)}
                onClick={() => onToggleVariable(option.key)}
                tone="cyan"
                className="shrink-0 rounded-md px-2.5 py-1.5 text-left leading-4 md:shrink touch:min-h-9"
              >
                <span className="line-clamp-2">{option.label}</span>
              </ToggleChip>
            ))}
          </div>
          <div className="mt-2 text-xs text-muted-foreground">Pick up to four variables.</div>
        </div>
        <div className="min-h-0 p-3 md:overflow-y-auto md:p-4">
          {loading && <InlineAlert loading>Loading graph values...</InlineAlert>}
          {!loading && !series.length && (
            <EmptyHint>No graphable values are available for the selected variables.</EmptyHint>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {series.map((item) => {
              const topPoints = item.points
                .slice()
                .sort((left, right) => right.value - left.value)
                .slice(0, 5)
              const selectedPoint = selectedBoundaryId
                ? item.points.find((point) => point.id === selectedBoundaryId)
                : null
              return (
                <section key={item.key} className="rounded-md border border-border bg-background p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="line-clamp-2 text-xs font-semibold leading-4 text-foreground">{item.label}</h4>
                      <div className="mt-1 text-xs text-muted-foreground">
                        mean {formatNullableNumber(item.distribution.mean)} | {formatNullableNumber(item.min)}-
                        {formatNullableNumber(item.max)}
                      </div>
                    </div>
                    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                  </div>
                  <ValueHistogram
                    plot={GraphKitHistogramPlot}
                    className="mt-2"
                    histogram={item.distribution}
                    height={106}
                    label={item.label}
                    unit="Areas"
                    formatValue={formatNullableNumber}
                    barColor={() => item.color}
                    markers={selectedPoint ? [{ value: selectedPoint.value, label: selectedPoint.name }] : []}
                    figureLabel="Report figure"
                  />
                  <div className="mt-3 space-y-1.5">
                    {topPoints.map((point) => (
                      <div key={point.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs">
                        <span className="truncate text-muted-foreground">{point.name}</span>
                        <span className="font-medium tabular-nums text-foreground">
                          {formatNullableNumber(point.value)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

export function MobileCanueBoundaryFeatureCard({
  card,
  onClose,
}: {
  card: CanueBoundaryFeatureCardData
  onClose: () => void
}) {
  return (
    <MobileFeatureCard title={card.title} subtitle="CANUE boundary" onClose={onClose}>
      <KeyValueRows
        className="rounded-md border border-border bg-muted/30 px-3 py-2"
        valueClassName="font-semibold"
        rows={[{ label: card.metricLabel, value: card.metricValue }]}
      />
      <div className="mt-3 text-xs text-muted-foreground">
        {formatNumber(card.recordCount)} {card.recordLabel}
      </div>
    </MobileFeatureCard>
  )
}
