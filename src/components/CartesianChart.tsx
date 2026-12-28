import { useRef } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { CartesianPlot, type CartesianPlotProps } from '../../vendor/graph-kit/src/react/CartesianPlot'

type Props = Omit<CartesianPlotProps, 'width' | 'height'> & {
  /** Pixels; without it the chart fills its container's height. */
  height?: number
  /**
   * With `horizontal`: the least height a bar may have. A ranked chart in a short pane draws its leading
   * rows that fit and says how many it left out, rather than crushing or scrolling them.
   */
  minRowHeight?: number
}

/** What the value axis and its labels take below a horizontal chart's bars. */
const AXIS_PX = 40
const NOTE_PX = 18
/** Under this height GraphKit draws no chart at all, so a note would cost the bars. */
const LEAST_PLOT_PX = 80

/** The leading rows that fit, and whether the rest need a note under the chart. */
export function rowsThatFit(count: number, height: number, minRowHeight: number) {
  if (height - NOTE_PX < LEAST_PLOT_PX || count * minRowHeight + AXIS_PX <= height) return count
  return Math.min(count, Math.max(1, Math.floor((height - AXIS_PX - NOTE_PX) / minRowHeight)))
}

/** PG Maps supplies the measured space and application theme. GraphKit owns the chart. */
export function CartesianChart({ height, minRowHeight, ...props }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const size = useElementSize(host, { box: 'content' })
  const total = props.labels.length
  const rows = minRowHeight && props.horizontal ? rowsThatFit(total, size.height, minRowHeight) : total
  const cut = rows < total
  const shown = cut
    ? {
        ...props,
        labels: props.labels.slice(0, rows),
        series: props.series.map((item) => ({
          ...item,
          values: item.values.slice(0, rows),
          colors: item.colors?.slice(0, rows),
        })),
      }
    : props
  return (
    <div
      ref={host}
      style={{ height: height ?? '100%' }}
      className="min-w-0 w-full text-muted-foreground [--gk-tooltip-bg:hsl(var(--popover))] [--gk-tooltip-fg:hsl(var(--popover-foreground))]"
    >
      <CartesianPlot {...shown} width={size.width} height={size.height - (cut ? NOTE_PX : 0)} />
      {cut && (
        <p className="truncate text-center text-xs" style={{ height: NOTE_PX }}>
          Top {rows} of {total}. Enlarge the panel for the rest.
        </p>
      )}
    </div>
  )
}
