/** What the lines and pins on the map stand for. Folded on a phone, where the map is small. */
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { MapPin } from './MapPin'
import type { LegendRow } from './mapLegend'

function Mark({ line, pin, day, text }: LegendRow) {
  if (line)
    return (
      <span
        className="h-1 w-6 rounded-full"
        style={
          line.dotted
            ? { background: `radial-gradient(circle, ${line.colour} 1.5px, transparent 2px) 0 50% / 6px 4px` }
            : { backgroundColor: line.colour }
        }
      />
    )
  return (
    pin && (
      <MapPin kind={pin} day={day}>
        {pin === 'price' || pin === 'chosen' ? '¥' : pin === 'stop' ? 'A' : text}
      </MapPin>
    )
  )
}

export function TripLegend({ rows }: { rows: LegendRow[] }) {
  if (!rows.length) return null
  return (
    <MapLegendPanel title="Legend" role="group" aria-label="Legend" collapsible defaultCollapsed="mobile">
      <div className="space-y-1 text-xs">
        {rows.map((row) => (
          <LegendItem
            key={row.id}
            color={row.line?.colour ?? ''}
            label={row.label}
            swatch={
              // One column for marks of every width, so the names line up.
              <span className="flex min-h-4 w-7 items-center justify-center" aria-hidden>
                <Mark {...row} />
              </span>
            }
          />
        ))}
      </div>
    </MapLegendPanel>
  )
}
