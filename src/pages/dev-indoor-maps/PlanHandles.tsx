import { useEffect, useMemo, useRef, useState } from 'react'
import { Move } from 'lucide-react'
import { useMap } from '@/components/ui/map'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { cn } from '@/lib/utils'
import { addCorner, middleOf, moveCorner, moveShape, partsOf, sidesOf, type Corner, type Shape } from './planOutline'
import { drawingColours } from './presentation'
import type { XY } from './walking'

const colour = drawingColours.selection
/** Sides shorter than this on the screen have no + of their own. */
const ROOM = 44
/** With more corners than this in view they would cover each other and the map. */
const MOST = 160

/** A point to drag, or the corners of a line or an area, the middles of its sides, and the whole of it. */
export function PlanHandles({
  shape,
  corner,
  onHold,
  onSnap,
  onCorner,
  onChange,
}: {
  shape: Shape
  corner?: Corner
  onHold: (shape: Shape) => void
  onSnap: (at: XY) => XY
  onCorner: (corner?: Corner) => void
  onChange: (shape: Shape, corner?: Corner) => void
}) {
  const { map, isLoaded } = useMap()
  const [view, setView] = useState(0)
  const dragged = useRef(0)
  useEffect(() => {
    if (!map || !isLoaded) return
    const read = () => setView((now) => now + 1)
    map.on('moveend', read)
    return () => void map.off('moveend', read)
  }, [map, isLoaded])
  const { corners, middles } = useMemo(() => {
    if (!map || view < 0) return { corners: [], middles: [] }
    const bounds = map.getBounds()
    const corners = partsOf(shape).flatMap((points, part) =>
      points.flatMap((at, i) => (bounds.contains(at) ? [{ part, at: i, place: at }] : [])),
    )
    if (corners.length > MOST) return { corners: [], middles: [] }
    return {
      corners,
      middles: sidesOf(shape).filter(
        ({ middle, ends: [a, b] }) => bounds.contains(middle) && map.project(a).dist(map.project(b)) >= ROOM,
      ),
    }
  }, [map, shape, view])
  /** A handle's marker: `to` is the shape with the handle at a place. */
  const drag = (to: (at: XY) => Shape, corner?: Corner) => ({
    draggable: true,
    onDrag: ({ lng, lat }: { lng: number; lat: number }) => onHold(to([lng, lat])),
    onDragEnd: ({ lng, lat }: { lng: number; lat: number }) => {
      dragged.current = Date.now()
      onChange(to([lng, lat]), corner)
    },
  })
  // A drag ends with a click on the handle.
  const tapped = (run: () => void) => () => void (Date.now() - dragged.current < 250 || run())
  const middle = middleOf({ shape })
  const moved = (at: XY) => moveShape(shape, [at[0] - middle[0], at[1] - middle[1]])
  if ('point' in shape)
    return (
      <MapMarker longitude={middle[0]} latitude={middle[1]} {...drag((at) => ({ point: onSnap(at) }))}>
        <MarkerContent>
          <div
            role="button"
            aria-label="Move this point"
            data-testid="plan-point"
            className="size-4 cursor-grab rounded-full border-2 border-white shadow-md"
            style={{ backgroundColor: colour }}
          />
        </MarkerContent>
      </MapMarker>
    )
  return (
    <>
      <MapMarker longitude={middle[0]} latitude={middle[1]} offset={[0, 'line' in shape ? -22 : 0]} {...drag(moved)}>
        <MarkerContent>
          <div
            role="button"
            aria-label="Move all of it"
            title="Move all of it"
            data-testid="plan-move"
            className="grid size-6 cursor-grab place-items-center rounded-full border border-foreground/30 bg-background text-foreground shadow-md"
          >
            <Move className="size-3.5" aria-hidden="true" />
          </div>
        </MarkerContent>
      </MapMarker>
      {middles.map(({ part, at, middle }) => {
        const added = { part, at: at + 1 }
        return (
          <MapMarker
            key={`side ${part} ${at}`}
            longitude={middle[0]}
            latitude={middle[1]}
            {...drag((to) => addCorner(shape, { part, at }, onSnap(to)), added)}
            onClick={tapped(() => onChange(addCorner(shape, { part, at }, middle), added))}
          >
            <MarkerContent>
              <div
                role="button"
                aria-label="Add a corner here"
                data-testid="plan-side"
                className="flex size-4 cursor-grab items-center justify-center rounded-full border border-foreground/40 bg-background/90 text-xs leading-none text-foreground shadow-sm"
              >
                +
              </div>
            </MarkerContent>
          </MapMarker>
        )
      })}
      {corners.map(({ part, at, place }) => {
        const here = corner?.part === part && corner.at === at
        return (
          <MapMarker
            key={`corner ${part} ${at}`}
            longitude={place[0]}
            latitude={place[1]}
            {...drag((to) => moveCorner(shape, { part, at }, onSnap(to)), { part, at })}
            onClick={tapped(() => onCorner(here ? undefined : { part, at }))}
          >
            <MarkerContent>
              <div
                role="button"
                aria-label={'Corner ' + (at + 1)}
                aria-pressed={here}
                data-testid="plan-corner"
                className={cn(
                  'size-3.5 cursor-grab rounded-full border-2 border-white shadow-md',
                  here && 'size-5 ring-2 ring-foreground',
                )}
                style={{ backgroundColor: colour }}
              />
            </MarkerContent>
          </MapMarker>
        )
      })}
    </>
  )
}
