import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
export * from '@pgmaps/geo-toolkit/ui/share-bars'

import { isValidElement, type ReactNode } from 'react'
import { ShareBars as BaseBars, type ShareBarsProps } from '@pgmaps/geo-toolkit/ui/share-bars'

export function figureText(label: ReactNode): string {
  if (typeof label === 'number' || typeof label === 'string') return String(label)
  if (Array.isArray(label)) return label.map(figureText).join(' ').trim()
  return isValidElement<{ children?: ReactNode }>(label) ? figureText(label.props.children) : ''
}

/** Keep selection, hover and formatting on the original bars. Export their raw values. */
export function ShareBars(props: ShareBarsProps) {
  const { items, series } = props
  return (
    <>
      <BaseBars {...props} />
      {items.length > 0 && (
        <AnalysisFigureButton
          build={() =>
            plots.categories(
              props['aria-label'] || 'Comparison',
              'Value',
              items.map((r, i) => figureText(r.label) || r.key || String(i + 1)),
              Array.from({ length: items.reduce((n, r) => Math.max(n, r.values.length), 0) }, (_, i) => ({
                name: figureText(series?.[i]?.label) || 'Series ' + (i + 1),
                color: series?.[i]?.color,
                values: items.map((r) => r.values[i]),
              })),
            )
          }
        />
      )}
    </>
  )
}
