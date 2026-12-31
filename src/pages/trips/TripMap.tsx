/** A trip on the map: a numbered pin a stop in its day's colour, and a dashed line joining each day's stops in order. */
import { useEffect, useMemo } from 'react'
import { MapMarker, MapRoute, MarkerContent, MarkerTooltip, useMap } from '@/components/ui/map'
import { dayColour, type Trip, type TripStop } from '@/lib/trips/model'
import { cn } from '@/lib/utils'

export function TripMap({
  trip,
  only,
  selected,
  onSelect,
}: {
  trip: Trip
  /** The stops of the area that is looked at. The others are left out. */
  only?: ReadonlySet<string>
  selected: string | null
  onSelect: (stopId: string) => void
}) {
  // A new array for a day's line only when a stop moved, not on every tick of a checkbox.
  const shown = (stop: TripStop) => stop.at && (!only || only.has(stop.id))
  const placed = JSON.stringify(trip.days.map((day) => day.stops.flatMap((stop) => (shown(stop) ? [stop.at] : []))))
  const lines = useMemo(() => JSON.parse(placed) as [number, number][][], [placed])
  return (
    <>
      {trip.days.map(
        (day, index) =>
          lines[index].length > 1 && (
            <MapRoute
              key={day.id}
              id={`trip-${day.id}`}
              coordinates={lines[index]}
              color={dayColour(index)}
              width={2.5}
              dashArray={[2, 1.5]}
              interactive={false}
            />
          ),
      )}
      {trip.days.flatMap((day, dayIndex) =>
        day.stops.map(
          (stop, index) =>
            stop.at &&
            shown(stop) && (
              <MapMarker key={stop.id} longitude={stop.at[0]} latitude={stop.at[1]} onClick={() => onSelect(stop.id)}>
                <MarkerContent>
                  <span
                    data-testid="trip-pin"
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full border-2 border-white text-2xs font-semibold text-white shadow-md',
                      stop.done && 'opacity-60',
                      selected === stop.id && 'size-8 text-xs ring-2 ring-foreground',
                    )}
                    style={{ backgroundColor: dayColour(dayIndex) }}
                  >
                    {stop.done ? '✓' : index + 1}
                  </span>
                </MarkerContent>
                <MarkerTooltip>
                  {stop.name} · Day {dayIndex + 1}
                </MarkerTooltip>
              </MapMarker>
            ),
        ),
      )}
    </>
  )
}

/** While mounted, the next click on the map gives a place. */
export function PickPlace({ onPick }: { onPick: (at: [number, number]) => void }) {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    const canvas = map.getCanvas()
    const before = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    const click = (event: { lngLat: { lng: number; lat: number } }) => onPick([event.lngLat.lng, event.lngLat.lat])
    map.on('click', click)
    return () => {
      map.off('click', click)
      canvas.style.cursor = before
    }
  }, [map, onPick])
  return null
}
