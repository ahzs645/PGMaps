/** The campus map's building numbers, for the visitor's map and the photo map. */
import { useEffect, useState } from 'react'
import type { Map as MapGL } from 'maplibre-gl'
import { mapSize } from '@pgmaps/geo-toolkit/map/map-size'
import { useMap } from '@/components/ui/map'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { cn } from '@/lib/utils'
import { buildingLabel, buildingNames, placeNumbers, type NameSide, type PlacedNumber } from './campusLabels'
import { OUTDOOR_ZOOM, type CampusMark } from './campusMarks'
import { campusPalette } from './presentation'
import { useDark } from './useDark'
import type { XY } from './walking'

/** Runs now, as the map moves, and when it settles onto ground whose heights have just come in. */
export function onEveryMove(map: MapGL, place: () => void) {
  place()
  const events = ['move', 'resize', 'idle'] as const
  for (const event of events) map.on(event, place)
  return () => {
    for (const event of events) map.off(event, place)
  }
}

export interface BuildingNumber {
  id: string
  at: XY
  /** What its button says. */
  label?: string
}
const samePlace = (a: PlacedNumber | undefined, b: PlacedNumber | undefined) =>
  a?.x === b?.x && a?.y === b?.y && a?.side === b?.side && (a === null) === (b === null)
const noStops: readonly XY[] = []
const noLandmarks: readonly CampusMark[] = []
/**
 * The building numbers, which are also the way into each building. A name stands beside a number where
 * there is room, so more of them show as the map comes closer.
 */
export function BuildingNumbers({
  numbers,
  notes,
  stops = noStops,
  landmarks = noLandmarks,
  names = 'room',
  cursor,
  onEnter,
}: {
  numbers: readonly BuildingNumber[]
  /** What to say of some buildings, in place of every name. The other numbers step back. */
  notes?: ReadonlyMap<string, string>
  /** Other labels that names keep clear of. */
  stops?: readonly XY[]
  /** The marks outdoors with a name under them, which show from `OUTDOOR_ZOOM`. */
  landmarks?: readonly CampusMark[]
  /** A name shows where there is room for it, or only for the number under the pointer. */
  names?: 'room' | 'hover'
  /** The pointer over a number that is a sign only. */
  cursor?: 'crosshair'
  /** Left out, the numbers are signs only, and a click on one is a click on the map under it. */
  onEnter?: (id: string) => void
}) {
  const { building, text } = campusPalette(useDark()).badge
  const { map, isLoaded } = useMap()
  /** How far each stands from its building, in pixels, and where its name goes; null where it has no room. */
  const [over, setOver] = useState<{ id: string; side: NameSide }>()
  const [places, setPlaces] = useState<readonly PlacedNumber[]>([])
  useEffect(() => {
    if (!map || !isLoaded) return
    return onEveryMove(map, () => {
      const homes = numbers.map(({ id, at }) => ({ id, at: map.project(at) }))
      setPlaces((last) => {
        const next = placeNumbers(homes, {
          notes,
          stops: [
            ...stops.map((at) => map.project(at)),
            ...(map.getZoom() < OUTDOOR_ZOOM ? noLandmarks : landmarks).map(({ at, name }) => {
              const { x, y } = map.project(at)
              return { x, y, under: name }
            }),
          ],
          // The map's buttons stand along its right edge.
          width: mapSize(map).width - 52,
          shown: last.map((p) => p?.side),
        })
        return last.length === next.length && next.every((p, i) => samePlace(p, last[i])) ? last : next
      })
    })
  }, [map, isLoaded, numbers, notes, stops, landmarks])
  return numbers.map(({ id, at, label }, i) => {
    const place = places[i]
    if (place === null) return null
    const note = notes?.get(id)
    const name = note ?? buildingNames[id]
    const side = names === 'room' || note ? place?.side : over?.id === id ? over.side : undefined
    const look = cn(
      'relative block min-h-6 min-w-6 rounded-md border border-white px-1.5 py-0.5 text-xs font-bold shadow',
      notes && !note && 'opacity-60',
    )
    const style = { backgroundColor: building, color: text, left: place?.x, top: place?.y }
    const sign = (
      <>
        {id}{' '}
        {name && side && (
          <span
            className={cn(
              'pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-md border bg-background/90 px-1.5 py-0.5 font-semibold text-foreground shadow-sm',
              side === 'right' ? 'left-full ml-0.5' : 'right-full mr-0.5',
            )}
          >
            {name}
          </span>
        )}
      </>
    )
    return (
      <MapMarker
        longitude={at[0]}
        latitude={at[1]}
        key={id}
        onMouseEnter={(event) => {
          if (names !== 'hover' || !map) return
          const box = map.getContainer().getBoundingClientRect()
          // Towards the middle of the map, where there is room for it, and over the numbers beside it.
          setOver({ id, side: event.clientX > box.left + box.width / 2 ? 'left' : 'right' })
          ;(event.currentTarget as HTMLElement).style.zIndex = '1'
        }}
        onMouseLeave={(event) => {
          setOver((was) => (was?.id === id ? undefined : was))
          ;(event.currentTarget as HTMLElement).style.zIndex = ''
        }}
      >
        <MarkerContent style={onEnter ? undefined : { cursor: cursor ?? 'default' }}>
          {onEnter ? (
            <button
              type="button"
              aria-label={buildingLabel(id, note, label)}
              className={cn(
                look,
                'transition-[filter,opacity] hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
              style={style}
              onClick={() => onEnter(id)}
            >
              {sign}
            </button>
          ) : (
            <span className={look} style={style}>
              {sign}
            </span>
          )}
        </MarkerContent>
      </MapMarker>
    )
  })
}
