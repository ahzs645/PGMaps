import type { ReactNode } from 'react'
import { useChartMarks } from '@pgmaps/geo-toolkit/ui/chart-marks'
import { cn } from '@/lib/utils'

/**
 * One bar from zero, with an optional line across it at a target or a limit. Rows of them share a
 * `max` and a `mark`, so the line runs straight down the group. The figure itself is written beside
 * the bar by whoever uses it: the bar is hidden from screen readers.
 */
export function MarkedBar({
  value,
  max,
  mark,
  color,
  className,
}: {
  /** `null` draws the track alone: not known, which is never zero. */
  value: number | null
  max: number
  mark?: number
  /** Defaults to the primary colour. */
  color?: string
  className?: string
}) {
  const { Measure } = useChartMarks()
  const at = (n: number) => (max > 0 ? Math.max(0, Math.min(100, (n / max) * 100)) : 0) + '%'
  return (
    <span aria-hidden="true" className={cn('relative block h-3', className)}>
      <span className="absolute inset-x-0 inset-y-0.5 overflow-hidden rounded-sm bg-muted">
        {Measure ? (
          <Measure
            value={value}
            min={0}
            max={max}
            color={color}
            className={cn('block h-full rounded-sm', !color && 'bg-primary')}
          />
        ) : (
          value !== null && (
            <span
              className={cn('block h-full rounded-sm', !color && 'bg-primary')}
              style={{ width: at(value), backgroundColor: color }}
            />
          )
        )}
      </span>
      {mark !== undefined && mark <= max && (
        <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: at(mark) }} />
      )}
    </span>
  )
}

/** A row of a bar chart: its name, its bar and its figure, aligned with the rows around it. */
export function MarkedBarRow({
  label,
  figure,
  ...bar
}: Parameters<typeof MarkedBar>[0] & { label: ReactNode; figure: ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-xs [@container(min-width:24rem)]:grid-cols-[8.5rem_minmax(0,1fr)_9.5rem]">
      <span className="min-w-0 truncate">{label}</span>
      <span className="text-right tabular-nums [@container(min-width:24rem)]:order-last">{figure}</span>
      <MarkedBar {...bar} className="col-span-2 [@container(min-width:24rem)]:col-span-1" />
    </li>
  )
}
