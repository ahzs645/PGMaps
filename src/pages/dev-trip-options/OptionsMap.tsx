/** The trip on the map: all of it, one day line by line, or the options of the decision being looked at. */
import { useEffect, useMemo, useState } from 'react'
import { MapMarker, MarkerContent, MarkerTooltip, useMap } from '@/components/ui/map'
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
import { usePicked, usePointed, usePointing } from './Pointing'
import { spotMark } from './mapLegend'
import { MapPin } from './MapPin'
import { placeMark } from './marks'
import { TripLines } from './TripLines'

export function OptionsMap({
  lines,
  faint,
  places,
  spots,
  options,
  focused,
  onLine,
  onPlace,
  onSpot,
  onOption,
}: {
  lines: Line[]
  /** The routes are only a backdrop to the options. */
  faint: boolean
  places: PlacePin[]
  spots: SpotPin[]
  options: OptionPin[]
  focused: string | null
  onOption: (id: string) => void
  onLine: (line: Line) => void
  onPlace: (pin: PlacePin) => void
  onSpot: (pin: SpotPin) => void
}) {
  const { point } = usePointing()
  const picked = usePicked()?.mark.key
  return (
    <>
      <TripLines lines={lines} faint={faint} onLine={onLine} />
      {places.map((pin) => (
        <MapMarker
          key={pin.id}
          longitude={pin.at[0]}
          latitude={pin.at[1]}
          onClick={() => onPlace(pin)}
          onMouseEnter={() => point(placeMark(pin.id, pin))}
          onMouseLeave={() => point(null)}
        >
          <MarkerContent>
            <MapPin kind="visit" day={pin.day}>
              {pin.order}
            </MapPin>
          </MarkerContent>
          {picked !== placeMark(pin.id, pin).key && (
            <MarkerTooltip>
              {pin.name} · Day {pin.day + 1}
            </MarkerTooltip>
          )}
        </MapMarker>
      ))}
      {spots
        .filter(({ kind }) => kind === 'stop')
        .map((pin) => (
          <MapMarker key={`stop-${pin.id}`} longitude={pin.at[0]} latitude={pin.at[1]} className="pointer-events-none">
            <MarkerContent>
              <span className="relative block" data-testid="stop-pin">
                <MapPin kind="stop">{pin.letter}</MapPin>
                <span className="absolute top-0 left-full ml-1 rounded-sm bg-background/90 px-1 text-xs font-medium leading-5 whitespace-nowrap text-foreground">
                  {pin.name}
                </span>
              </span>
            </MarkerContent>
          </MapMarker>
        ))}
      {spots
        .filter(({ kind }) => kind !== 'stop')
        .map((pin) => (
          <MapMarker
            key={pin.kind + pin.id}
            longitude={pin.at[0]}
            latitude={pin.at[1]}
            onClick={() => onSpot(pin)}
            onMouseEnter={() => point(placeMark(pin.id, pin))}
            onMouseLeave={() => point(null)}
          >
            <MarkerContent>
              <span data-testid={`${pin.kind}-pin`}>
                <MapPin kind={spotMark(pin)} colour={pin.colour} />
              </span>
            </MarkerContent>
            {picked !== placeMark(pin.id, pin).key && (
              <MarkerTooltip>
                {pin.name}
                {pin.words && ` · ${pin.words}`}
              </MarkerTooltip>
            )}
          </MapMarker>
        ))}
      <Prices options={options} focused={focused} onOption={onOption} />
      <Marked />
    </>
  )
}

/** A ring round the place a row points at, with its name once it is picked. It lets every click through. */
function Marked() {
  const picked = usePicked()?.mark
  const pointed = usePointed()
  return [picked, pointed?.key === picked?.key ? null : pointed].map(
    (mark) =>
      mark?.at && (
        <MapMarker key={mark.key} longitude={mark.at[0]} latitude={mark.at[1]} className="pointer-events-none">
          <MarkerContent>
            <span className="relative flex size-9 items-center justify-center" data-testid="marked">
              <span
                className={cn(
                  'absolute inset-0 rounded-full border-2 border-primary bg-primary/15 shadow-md',
                  mark !== picked && 'opacity-70',
                )}
              />
              {mark === picked && (
                <span className="absolute top-full mt-1 max-w-64 truncate rounded-md border bg-popover px-2 py-0.5 text-xs font-medium whitespace-nowrap text-popover-foreground shadow-md">
                  {mark.name}
                </span>
              )}
            </span>
          </MarkerContent>
        </MapMarker>
      ),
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
                className="block"
                style={shift ? { transform: `translateY(${shift}px)` } : undefined}
              >
                <MapPin
                  kind={lead.chosen ? 'chosen' : 'price'}
                  className={cn(
                    lead.out && 'line-through opacity-60',
                    focused === lead.id && pins.length === 1 && 'ring-2 ring-foreground',
                  )}
                >
                  {text}
                </MapPin>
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
