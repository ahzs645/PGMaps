import { useRef } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { CartesianPlot, type CartesianPlotProps } from '../../vendor/graph-kit/src/react/CartesianPlot'

type Props = Omit<CartesianPlotProps, 'width' | 'height'> & { height?: number }

/** PG Maps supplies the measured space and application theme. GraphKit owns the chart. */
export function CartesianChart({ height, ...props }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const size = useElementSize(host, { box: 'content' })
  return (
    <div
      ref={host}
      style={{ height: height ?? '100%' }}
      className="min-w-0 w-full text-muted-foreground [--gk-tooltip-bg:hsl(var(--popover))] [--gk-tooltip-fg:hsl(var(--popover-foreground))]"
    >
      <CartesianPlot {...props} width={size.width} height={size.height} />
    </div>
  )
}
