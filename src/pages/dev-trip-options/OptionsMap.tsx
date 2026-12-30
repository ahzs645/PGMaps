/** The trip on the map: all of it, one day line by line, or the options of the decision being looked at. */
import { MapMarker, MapRoute, MarkerContent, MarkerTooltip } from '@/components/ui/map'
import { dayColour } from '@/lib/trips/model'
import { cn } from '@/lib/utils'
import type { Line, OptionPin, PlacePin } from './mapContent'

export function OptionsMap({
  lines,
  faint,
  places,
  options,
  focused,
  onOption,
  onDay,
}: {
  lines: Line[]
  /** The routes are only a backdrop to the options. */
  faint: boolean
  places: PlacePin[]
  options: OptionPin[]
  focused: string | null
  onOption: (id: string) => void
  onDay: (day: number) => void
}) {
  return (
    <>
      {lines.map((line) => (
        <MapRoute
          key={line.id + line.walk}
          id={`trip-options-${line.id}${line.walk ? '-walk' : ''}`}
          coordinates={line.coordinates}
          color={line.colour}
          width={line.walk ? 2.5 : 4}
          opacity={faint ? 0.25 : 0.85}
          dashArray={line.walk ? [1, 1.5] : undefined}
          interactive={false}
        />
      ))}
      {places.map((pin) => (
        <MapMarker key={pin.id} longitude={pin.at[0]} latitude={pin.at[1]} onClick={() => onDay(pin.day)}>
          <MarkerContent>
            <span
              className={cn(
                'flex items-center justify-center rounded-full border-2 border-white text-2xs font-semibold text-white shadow-md',
                pin.order ? 'size-6' : 'size-3.5',
              )}
              style={{ backgroundColor: dayColour(pin.day) }}
            >
              {pin.order}
            </span>
          </MarkerContent>
          <MarkerTooltip>
            {pin.name} · Day {pin.day + 1}
          </MarkerTooltip>
        </MapMarker>
      ))}
      {options.map((pin) => (
        <MapMarker key={pin.id} longitude={pin.at[0]} latitude={pin.at[1]} onClick={() => onOption(pin.id)}>
          <MarkerContent>
            <span
              data-testid="option-pin"
              className={cn(
                'block rounded-full border px-2 py-0.5 text-2xs font-semibold whitespace-nowrap shadow-md',
                pin.chosen
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-foreground',
                pin.out && 'line-through opacity-60',
                focused === pin.id && 'ring-2 ring-foreground',
              )}
            >
              {pin.label}
            </span>
          </MarkerContent>
          <MarkerTooltip>
            {pin.title} · {pin.words}
          </MarkerTooltip>
        </MapMarker>
      ))}
    </>
  )
}
