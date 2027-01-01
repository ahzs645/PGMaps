/** What the lines and pins on the map stand for. Folded on a phone, where the map is small. */
import type { Map as MapInstance } from 'maplibre-gl'
import { useMemo } from 'react'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { MapPin, NearbyDot } from './MapPin'
import { inView, mapLegend, type LegendRow, type MapContent } from './mapLegend'
import { useMapCorners } from './useMapCorners'

const stripes = (colours: string[]) =>
  colours
    .map((colour, index) => `${colour} ${(index / colours.length) * 100}% ${((index + 1) / colours.length) * 100}%`)
    .join(', ')

const NONE: LegendRow[] = []

function Mark({ line, pin, day, text, colour, nearby }: LegendRow) {
  if (nearby) return <NearbyDot />
  if (line)
    return (
      <span
        className="h-1 w-6 rounded-full"
        style={
          line.dotted
            ? { background: `radial-gradient(circle, ${line.colour} 1.5px, transparent 2px) 0 50% / 6px 4px` }
            : line.colours
              ? { background: `linear-gradient(to right, ${stripes(line.colours)})` }
              : { backgroundColor: line.colour }
        }
      />
    )
  return (
    pin && (
      <MapPin kind={pin} day={day} colour={colour}>
        {pin === 'price' || pin === 'chosen' ? '¥' : pin === 'stop' ? 'A' : text}
      </MapPin>
    )
  )
}

export function TripLegend({
  map,
  content,
  faint,
  more = NONE,
}: {
  map: MapInstance | null
  content: MapContent
  faint: boolean
  /** What else is drawn, as a layer of its own. */
  more?: LegendRow[]
}) {
  // Kept here, so that a moving map draws the legend again and not the page.
  const corners = useMapCorners(map)
  const rows = useMemo(() => [...mapLegend(inView(content, corners), faint), ...more], [content, corners, faint, more])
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
