import { Children, Fragment, isValidElement, type ComponentProps, type ReactNode } from 'react'
import { legendOrder, type LegendKind } from '@/lib/legendOrder'
import { cn } from '@/lib/utils'
import { LegendItem } from './map-panels'

const flat = (children: ReactNode): ReactNode[] =>
  Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment ? flat(child.props.children) : [child],
  )
const itemOf = (row: ReactNode) =>
  isValidElement<ComponentProps<typeof LegendItem>>(row) && row.type === LegendItem ? row.props : undefined

function kindOf(row: ReactNode): LegendKind | undefined {
  const item = itemOf(row)
  if (!item) return
  if (item.swatchShape === 'line' || item.swatchShape === 'dashed-line') return 'line'
  return item.swatchShape === 'square' ? 'area' : 'point'
}

/**
 * The rows of a legend that mixes points, lines and areas. Give it `LegendItem`s in any order: each kind
 * is kept together. `order` sets it by hand: labels to put first, or `"given"` for the order written.
 */
export function LegendList({
  order,
  className,
  children,
}: {
  order?: 'given' | readonly string[]
  className?: string
  children: ReactNode
}) {
  const rows = legendOrder(flat(children), kindOf, order, (row) => {
    const label = itemOf(row)?.label
    return typeof label === 'string' ? label : undefined
  })
  return <div className={cn('space-y-1', className)}>{rows}</div>
}
