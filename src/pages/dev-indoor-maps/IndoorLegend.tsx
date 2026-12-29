import { LegendList } from '@/components/ui/legend-list'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import type { IndoorLegendEntry } from './presentation'

const shapes = { area: 'square', line: 'line', dash: 'dashed-line', point: 'circle' } as const

/** The key for what a view draws, from `indoorLegend`; nothing when the view draws none of it. */
export function IndoorLegend({
  entries,
  title = 'Legend',
  steady,
}: {
  entries: IndoorLegendEntry[]
  title?: string
  /**
   * For a map that changes its entries as it zooms. The zoom buttons stand on the legend, so it keeps one height and
   * scrolls: the button under the pointer stays there. The cut last row shows that there is more.
   */
  steady?: boolean
}) {
  if (!entries.length) return null
  return (
    <MapLegendPanel
      title={title}
      collapsible
      defaultCollapsed="mobile"
      width="sm"
      contentClassName={steady ? 'h-[8.5rem]' : undefined}
      data-testid="indoor-legend"
    >
      <LegendList className="space-y-0.5 workspace-desktop:space-y-1">
        {entries.map((entry) => (
          <LegendItem
            key={entry.id}
            color={entry.colour}
            label={entry.label}
            swatchShape={shapes[entry.symbol]}
            // A drawn colour can sit close to the panel's own: an edge keeps a pale swatch visible.
            swatch={
              entry.symbol === 'area' ? (
                <span
                  className="size-2.5 rounded-sm border border-foreground/25"
                  style={{ backgroundColor: entry.colour }}
                />
              ) : undefined
            }
          />
        ))}
      </LegendList>
    </MapLegendPanel>
  )
}
