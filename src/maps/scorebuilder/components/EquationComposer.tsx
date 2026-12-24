import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react'
import { EmptyHint } from '@/components/ui/result-list'
import { cn } from '@/lib/utils'
import { SCORE_METRICS } from '../constants'
import type { ScoreMetricDefinition, ScoreMetricKey, ScoreMetricWeightMap } from '../types'
import { getCategoryTone } from './scoreBuilderPanelUtils'

export function PriorityMode({
  order,
  weights,
  metrics = SCORE_METRICS,
  onMove,
  onFocus,
  onRemove,
}: {
  order: ScoreMetricKey[]
  weights: ScoreMetricWeightMap
  metrics?: ScoreMetricDefinition[]
  onMove: (metric: ScoreMetricKey, direction: -1 | 1) => void
  onFocus: (metric: ScoreMetricKey) => void
  onRemove: (metric: ScoreMetricKey) => void
}) {
  if (order.length === 0) {
    return (
      <EmptyHint className="rounded-md px-3 py-4">Add metrics, then rank them from most to least important.</EmptyHint>
    )
  }

  return (
    <div className="space-y-2">
      {order.map((metricKey, index) => {
        const metric = metrics.find((entry) => entry.key === metricKey)
        if (!metric) return null
        const value = weights[metricKey]
        const projected = order.length <= 1 ? 70 : Math.round(80 - (index * 55) / (order.length - 1))
        return (
          <div
            key={metricKey}
            onMouseEnter={() => onFocus(metricKey)}
            className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 p-2"
          >
            <GripVertical className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="w-5 shrink-0 text-right font-mono text-xs text-muted-foreground">{index + 1}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-foreground">{metric.label}</div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-background">
                <div className={cn('h-full', getCategoryTone(metric.category))} style={{ width: `${projected}%` }} />
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {metric.directionLabel} · current {Math.abs(value)} · ranked {projected}
              </div>
            </div>
            <div className="flex shrink-0 flex-col gap-1">
              <button
                type="button"
                onClick={() => onMove(metricKey, -1)}
                disabled={index === 0}
                className="rounded border border-input p-1 text-muted-foreground disabled:opacity-35"
                title="Move up"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onMove(metricKey, 1)}
                disabled={index === order.length - 1}
                className="rounded border border-input p-1 text-muted-foreground disabled:opacity-35"
                title="Move down"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onRemove(metricKey)}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              title="Remove metric"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
