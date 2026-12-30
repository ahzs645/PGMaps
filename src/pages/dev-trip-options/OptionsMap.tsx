/** The trip on the map: all of it, one day line by line, or the options of the decision being looked at. */
import { useEffect, useMemo, useState } from 'react'
import { MapMarker, MapRoute, MarkerContent, MarkerTooltip, useMap } from '@/components/ui/map'
import { dayColour } from '@/lib/trips/model'
import { cn } from '@/lib/utils'
import {
  boundsOf,
  priceLabels,
  type Line,
  type OptionPin,
  type PlacePin,
  type PriceLabel,
  type SpotPin,
} from './mapContent'

export function OptionsMap({
  lines,
  faint,
  places,
  spots,
  options,
  focused,
  onWay,
  onSpot,
  onOption,
  onDay,
}: {
  lines: Line[]
  /** The routes are only a backdrop to the options. */
  faint: boolean
  places: PlacePin[]
  spots: SpotPin[]
  options: OptionPin[]
  focused: string | null
  onOption: (id: string) => void
  onDay: (day: number) => void
  /** A line of a journey was clicked: its position in `tripJourneys`. */
  onWay: (journey: number) => void
  onSpot: (pin: SpotPin) => void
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
          opacity={faint ? 0.25 : line.faint ? 0.35 : 0.85}
          dashArray={line.walk ? [1, 1.5] : undefined}
          interactive={line.way !== undefined}
          onClick={line.way === undefined ? undefined : () => onWay(line.way ?? 0)}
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
      {spots.map((pin) => (
        <MapMarker key={pin.kind + pin.id} longitude={pin.at[0]} latitude={pin.at[1]} onClick={() => onSpot(pin)}>
          <MarkerContent>
            <span
              data-testid={`${pin.kind}-pin`}
              className={cn(
                'block border-2 shadow-md',
                pin.kind === 'station' && 'size-2.5 rounded-xs border-foreground bg-background',
                pin.kind === 'place' && 'size-3.5 rounded-full border-background bg-muted-foreground',
                pin.kind === 'end' && 'size-4 rounded-full border-foreground bg-background',
                pin.kind === 'picked' && 'size-4 rounded-full border-background bg-primary',
                pin.wanted && 'bg-warning',
              )}
            />
          </MarkerContent>
          <MarkerTooltip>
            {pin.name}
            {pin.words && ` · ${pin.words}`}
          </MarkerTooltip>
        </MapMarker>
      ))}
      <Prices options={options} focused={focused} onOption={onOption} />
    </>
  )
}

/** What each option costs, where it is. Prices too close to read are one label, which a click takes apart. */
function Prices({
  options,
  focused,
  onOption,
}: {
  options: OptionPin[]
  focused: string | null
  onOption: (id: string) => void
}) {
  const { map } = useMap()
  const [zoom, setZoom] = useState(() => map?.getZoom() ?? 10)
  useEffect(() => {
    if (!map) return
    // A tenth of a level moves a label by a pixel or two, so it need not follow closer.
    const read = () => setZoom(Math.round(map.getZoom() * 10) / 10)
    read()
    map.on('zoom', read)
    return () => {
      map.off('zoom', read)
    }
  }, [map])
  const labels = useMemo(() => priceLabels(options, zoom, focused), [options, zoom, focused])
  const open = ({ pins, lead }: PriceLabel) => {
    const bounds = pins.length > 1 && boundsOf(pins.map(({ at }) => at))
    const closer = bounds && map?.cameraForBounds(bounds, { padding: 140, maxZoom: 18 })
    // Too close together to come apart: open the one the label speaks for.
    if (closer && (closer.zoom ?? 0) > zoom + 0.2) map?.easeTo(closer)
    else onOption(lead.id)
  }
  return (
    <>
      {labels
        .filter(({ pins, shift }) => pins.length > 1 || shift)
        .flatMap(({ pins }) => pins)
        .map((pin) => (
          <MapMarker key={`at-${pin.id}`} longitude={pin.at[0]} latitude={pin.at[1]} onClick={() => onOption(pin.id)}>
            <MarkerContent>
              <span
                data-testid="option-dot"
                className={cn(
                  'block size-3 rounded-full border-2 border-background bg-foreground shadow-md',
                  pin.chosen && 'bg-primary',
                  pin.out && 'opacity-60',
                )}
              />
            </MarkerContent>
            <MarkerTooltip>
              {pin.title} · {pin.label}
            </MarkerTooltip>
          </MapMarker>
        ))}
      {labels.map((label) => {
        const { pins, lead, at, text, shift } = label
        return (
          <MapMarker
            key={pins.map(({ id }) => id).join()}
            longitude={at[0]}
            latitude={at[1]}
            onClick={() => open(label)}
          >
            <MarkerContent>
              <span
                data-testid="option-pin"
                className={cn(
                  'block rounded-full border px-2 py-0.5 text-2xs font-semibold whitespace-nowrap shadow-md',
                  lead.chosen
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground',
                  lead.out && 'line-through opacity-60',
                  focused === lead.id && pins.length === 1 && 'ring-2 ring-foreground',
                )}
                style={shift ? { transform: `translateY(${shift}px)` } : undefined}
              >
                {text}
              </span>
            </MarkerContent>
            <MarkerTooltip>
              {pins.length > 1 ? (
                <ul>
                  {pins.map((pin) => (
                    <li key={pin.id}>
                      {pin.title} · {pin.label}
                    </li>
                  ))}
                </ul>
              ) : (
                `${lead.title} · ${lead.words}`
              )}
            </MarkerTooltip>
          </MapMarker>
        )
      })}
    </>
  )
}
