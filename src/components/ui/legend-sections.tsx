import { legendSections, type LegendEntry, type LegendSection } from '@/lib/mapApps/legend'
import { legendOrder } from '@/lib/legendOrder'
import type { ReactNode } from 'react'
import { LegendItem, MapLegendSection } from './map-panels'

const kindOf = ({ symbol, dashed }: LegendEntry) =>
  dashed || symbol === 'line' ? 'line' : symbol === 'point' ? 'point' : 'area'

/** The full layer list carries counts. Keep the same compact key on both maps. */
export function LegendSections({
  sections,
  active,
  toggle,
  swatch,
  grouped = true,
}: {
  sections: readonly LegendSection[]
  /** False where the panel's title already names the only section (`legendHeading`). */
  grouped?: boolean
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
              swatch={swatch?.(entry)}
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
