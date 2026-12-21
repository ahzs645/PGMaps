import { legendSections, type LegendEntry, type LegendSection } from '@/lib/mapApps/legend'
import type { ReactNode } from 'react'
import { LegendItem, MapLegendSection } from './map-panels'

/** The full layer list carries counts. Keep the same compact key on both maps. */
export function LegendSections({
  sections,
  active,
  toggle,
  swatch,
}: {
  sections: readonly LegendSection[]
  active?: (entry: LegendEntry) => boolean
  toggle?: (entry: LegendEntry) => void
  swatch?: (entry: LegendEntry) => ReactNode
}) {
  return (
    <>
      {legendSections([], sections).map(({ title, columns, entries }, index) => (
        <MapLegendSection key={index} role="group" aria-label={title} title={title} columns={columns}>
          {entries.map((entry, row) => (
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
