import { useEffect, useRef, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { cn } from '@/lib/utils'
import { markColour, markKinds, markNumber, onFloor, OUTDOOR_ZOOM, type CampusMark } from './campusMarks'
import { MarkPicture } from './MarkPicture'
import { useLogoUrl } from './state/logoPictures'
import { drawingColours } from './presentation'
import type { XY } from './walking'

/** The marks outdoors, standing on the ground. Those on a floor are drawn with it (`floorOverlay.ts`). */
export function OutdoorMarks({
  marks,
  chosen,
  onMark,
  onMove,
  passive,
  always,
}: {
  marks: readonly CampusMark[]
  chosen?: string
  onMark: (mark: CampusMark) => void
  /** The chosen one can be dragged. */
  onMove?: (mark: CampusMark, at: XY) => void
  /** Taps go through to the map. */
  passive?: boolean
  /** However far out the map is. */
  always?: boolean
}) {
  const { map, isLoaded } = useMap()
  const logoUrl = useLogoUrl()
  const [close, setClose] = useState(false)
  useEffect(() => {
    if (!map || !isLoaded) return
    const read = () => setClose(map.getZoom() >= OUTDOOR_ZOOM)
    read()
    map.on('zoom', read)
    return () => {
      map.off('zoom', read)
    }
  }, [map, isLoaded])
  const dragged = useRef(0)
  // Later ones lie on top: a lot's name never covers the icon of something in the lot.
  const named = (mark: CampusMark) => (markKinds[mark.kind].landmark ? 1 : 0)
  return marks
    .filter((mark) => !onFloor(mark) && (close || always || mark.id === chosen))
    .sort((a, b) => named(b) - named(a))
    .map((mark) => {
      const own = mark.id === chosen
      const logo = !!logoUrl(mark.logo)
      return (
        <MapMarker
          // A marker reads its class once, so it is another one while taps go through it.
          key={mark.id + (passive ? ' passive' : '') + (own ? ' chosen' : '')}
          longitude={mark.at[0]}
          latitude={mark.at[1]}
          className={passive ? 'pointer-events-none' : undefined}
          draggable={own && !!onMove && !passive}
          onDragEnd={({ lng, lat }) => {
            dragged.current = Date.now()
            onMove?.(mark, [lng, lat])
          }}
        >
          <MarkerContent>
            <button
              type="button"
              aria-label={mark.name}
              aria-pressed={own}
              title={mark.name}
              data-testid="outdoor-mark"
              tabIndex={passive ? -1 : undefined}
              className={cn(
                'relative grid place-items-center rounded-full border-2 border-white text-white shadow-md',
                // A logo needs more room than an icon to be told apart.
                logo ? (own ? 'size-11' : 'size-9') : own ? 'size-8' : 'size-6 [&>svg]:size-3.5',
                own && onMove && 'cursor-grab',
              )}
              style={{
                backgroundColor: logo ? 'white' : markColour(mark),
                borderColor: logo ? markColour(mark) : undefined,
              }}
              onClick={(e) => {
                // A tap elsewhere on the map folds a phone's panel away.
                e.stopPropagation()
                // A drag ends with a click on what was dragged.
                if (Date.now() - dragged.current > 250) onMark(mark)
              }}
            >
              {markNumber(mark) ? (
                <span className="text-xs font-bold">{markNumber(mark)}</span>
              ) : (
                <MarkPicture mark={mark} size="map" className="size-full rounded-full p-0.5" />
              )}
              {own && (
                <span
                  className="absolute bottom-full mb-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold"
                  style={{ backgroundColor: drawingColours.selection }}
                >
                  {mark.name}
                </span>
              )}
              {!own && close && markKinds[mark.kind].landmark && (
                <span className="pointer-events-none absolute top-full mt-0.5 whitespace-nowrap rounded bg-background/85 px-1 text-xs font-medium text-foreground">
                  {mark.name}
                </span>
              )}
            </button>
          </MarkerContent>
        </MapMarker>
      )
    })
}
