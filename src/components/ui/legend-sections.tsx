import { legendSections, type LegendEntry, type LegendSection } from '@/lib/mapApps/legend'
import { legendOrder } from '@/lib/legendOrder'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'
import { LegendItem, MapLegendSection } from './map-panels'

const kindOf = ({ symbol, dashed }: LegendEntry) =>
  dashed || symbol === 'line' ? 'line' : symbol === 'point' ? 'point' : 'area'

/**
 * A row's own mark, centred in the column the widest one (a line) takes, as the layer list's are. For a
 * `LegendItem` beside `LegendSections alignLabels`.
 */
export function LegendColumnSwatch({ entry, children }: { entry: LegendEntry; children?: ReactNode }) {
  const { color, dashed, symbol } = entry
  const line = dashed || symbol === 'line'
  return (
    <span className="flex w-5 shrink-0 items-center justify-center">
      {children ?? (
        <span
          className={cn(line ? 'h-0.5 w-5' : 'size-2.5', symbol === 'point' && !line ? 'rounded-full' : 'rounded-sm')}
          style={
            dashed
              ? { backgroundImage: `repeating-linear-gradient(to right, ${color} 0 5px, transparent 5px 8px)` }
              : { backgroundColor: color }
          }
        />
      )}
    </span>
  )
}

/** The full layer list carries counts. Keep the same compact key on both maps. */
export function LegendSections({
  sections,
  active,
  toggle,
  swatch,
  grouped = true,
  alignLabels = false,
}: {
  sections: readonly LegendSection[]
  /** False where the panel's title already names the only section (`legendHeading`). */
  grouped?: boolean
  /** Start every label at the same place, where lines, areas and signs of different widths are mixed. */
  alignLabels?: boolean
  active?: (entry: LegendEntry) => boolean
  toggle?: (entry: LegendEntry) => void
  swatch?: (entry: LegendEntry) => ReactNode
}) {
  return (
    <>
      {legendSections([], sections).map(({ title, columns, entries, order }, index) => (
        <MapLegendSection
          key={index}
          role="group"
          aria-label={title || undefined}
          title={grouped ? title : undefined}
          columns={columns}
        >
          {legendOrder(entries, kindOf, order).map((entry, row) => (
            <LegendItem
              key={row}
              color={entry.color}
              label={entry.label}
              value={entry.detail}
              active={active?.(entry)}
              onClick={toggle && entry.layer ? () => toggle(entry) : undefined}
              swatch={
                alignLabels ? <LegendColumnSwatch entry={entry}>{swatch?.(entry)}</LegendColumnSwatch> : swatch?.(entry)
              }
              swatchShape={
                entry.dashed
                  ? 'dashed-line'
                  : entry.symbol === 'point'
                    ? 'circle'
                    : entry.symbol === 'line'
                      ? 'line'
                      : 'square'
              }
            />
          ))}
        </MapLegendSection>
      ))}
    </>
  )
}
