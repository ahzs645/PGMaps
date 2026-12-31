import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import { cn } from '@/lib/utils'
import { markColour, markInk, markKinds, markNumber, onFloor, OUTDOOR_ZOOM, type CampusMark } from './campusMarks'
import type { LabelBox } from './campusLabels'
import { isOval, pinSize } from './logoPins'
import { layMarks, markOrder, markSize, numberBox, type LabelRoom, type PlacedMark } from './markLayout'
import { MarkPicture } from './MarkPicture'
import { useLogoUrl } from './state/logoPictures'
import { drawingColours } from './presentation'
import { useDark } from './useDark'
import type { XY } from './walking'

/** An arrow on the ground the way a sign's front looks, and one behind it when the back can be read too. */
const Front = ({ mark, faces, dark }: { mark: CampusMark; faces: number; dark: boolean }) => (
  <MapMarker
    longitude={mark.at[0]}
    latitude={mark.at[1]}
    rotation={faces}
    rotationAlignment="map"
    pitchAlignment="map"
    className="pointer-events-none"
  >
    <MarkerContent>
      <svg viewBox="-36 -36 72 72" width={72} height={72} aria-hidden="true" data-testid="mark-front">
        <g fill={markColour(mark, dark)} stroke={markInk(dark)} strokeWidth={2} strokeLinejoin="round">
          <path d="M0-34 12-19H-12Z" />
          {mark.bothSides && <path d="M0 34 12 19H-12Z" />}
        </g>
      </svg>
    </MarkerContent>
  </MapMarker>
)

/** Reserve the actual floor, zoom and legend controls, including the phone's insets. */
function controlBoxes(canvas: HTMLElement): LabelBox[] {
  const root = canvas.closest('[data-indoor-map]')
  if (!root) return []
  const origin = canvas.getBoundingClientRect()
  const controls = root.querySelectorAll('[data-map-chrome], .indoor-map-tools')
  return Array.from(controls).flatMap((control) => {
    const { left, top, width, height } = control.getBoundingClientRect()
    if (!width || !height) return []
    return [
      { x: left - origin.left + width / 2, y: top - origin.top + height / 2, width: width + 4, height: height + 4 },
    ]
  })
}

/** A logo needs more room than an icon to be told apart, and one that is an oval has an oval pin. */
const pinOf = (mark: CampusMark, own: boolean, logo: boolean) =>
  logo ? pinSize(mark.logo, own ? 44 : 36) : pinSize(undefined, markSize(own))

/** The marks outdoors, standing on the ground. Those on a floor are drawn with it (`floorOverlay.ts`). */
export function OutdoorMarks({
  marks,
  chosen,
  avoid,
  room,
  onMark,
  onMove,
  passive,
  always,
}: {
  marks: readonly CampusMark[]
  chosen?: string
  /** The bus shelter already has a tap target. */
  avoid?: readonly XY[]
  /** What the building numbers and names and the chosen room cover. They come first. */
  room?: LabelRoom
  onMark: (mark: CampusMark) => void
  /** The chosen one can be dragged. */
  onMove?: (mark: CampusMark, at: XY) => void
  /** Taps go through to the map. */
  passive?: boolean
  /** However far out the map is. */
  always?: boolean
}) {
  const dark = useDark()
  const { map, isLoaded } = useMap()
  const logoUrl = useLogoUrl()
  const [close, setClose] = useState(false)
  const outdoor = useMemo(
    () =>
      markOrder(
        marks.filter((mark) => !onFloor(mark)),
        chosen,
      ),
    [marks, chosen],
  )
  const [placed, setPlaced] = useState<readonly PlacedMark[]>([])
  const last = useRef<readonly PlacedMark[]>([])
  useEffect(() => {
    if (!map || !isLoaded) return
    let controls: LabelBox[] = []
    const read = () => {
      const near = map.getZoom() >= OUTDOOR_ZOOM
      setClose(near)
      if (always || passive) return
      const { marks: next, boxes } = layMarks(near ? outdoor : outdoor.filter((mark) => mark.id === chosen), chosen, {
        project: (mark) => map.project(mark.at),
        size: (mark, own) => pinOf(mark, own, !!logoUrl(mark.logo)),
        labels: [...(room?.boxes ?? []), ...(room?.chosen ? [room.chosen] : [])],
        reserved: [...controls, ...(avoid ?? []).map((at) => numberBox(map.project(at)))],
        shown: last.current,
      })
      if (room && JSON.stringify(boxes) !== JSON.stringify(room.marks)) {
        room.marks = boxes
        // An open floor keeps its names clear of them.
        map.triggerRepaint()
      }
      if (JSON.stringify(next) === JSON.stringify(last.current)) return
      last.current = next
      setPlaced(next)
    }
    // The numbers move first and then call, so the marks never go round where they were.
    const moved = () => {
      if (!room?.boxes) read()
    }
    // Keep DOM layout reads out of camera animation. Moving the sheet changes the map's size.
    const measure = () => {
      controls = controlBoxes(map.getContainer())
      read()
    }
    measure()
    const leave = room?.follow(read)
    map.on('move', moved)
    map.on('resize', measure)
    map.on('idle', measure)
    return () => {
      leave?.()
      if (room) room.marks = []
      map.off('move', moved)
      map.off('resize', measure)
      map.off('idle', measure)
    }
  }, [map, isLoaded, outdoor, chosen, avoid, room, always, passive, logoUrl])
  const dragged = useRef(0)
  const [held, setHeld] = useState(false)
  // Later ones lie on top: a lot's name never covers the icon of something in the lot.
  const named = (mark: CampusMark) => (markKinds[mark.kind].landmark ? 1 : 0)
  const places = new Map(placed.map((at) => [at.id, at]))
  return outdoor
    .filter((mark) => always || mark.id === chosen || (close && (passive || places.has(mark.id))))
    .sort((a, b) => named(b) - named(a))
    .map((mark) => {
      const own = mark.id === chosen
      const logo = !!logoUrl(mark.logo)
      const free = always || passive
      const at = free ? undefined : places.get(mark.id)
      const round = !logo || !isOval(mark.logo)
      // In the editor every name shows.
      const name = free ? (own ? 'above' : close && named(mark) ? 'under' : undefined) : at?.name
      return (
        <Fragment key={mark.id + (passive ? ' passive' : '') + (own ? ' chosen' : '')}>
          {/* It would stay behind while its mark is dragged. */}
          {mark.faces !== undefined && (own ? !held : always && close) && (
            <Front mark={mark} faces={mark.faces} dark={dark} />
          )}
          {/* A marker reads its class once, so it is another one while taps go through it. */}
          <MapMarker
            longitude={mark.at[0]}
            latitude={mark.at[1]}
            className={passive ? 'pointer-events-none' : undefined}
            draggable={own && !!onMove && !passive}
            onDragStart={() => setHeld(true)}
            onDragEnd={({ lng, lat }) => {
              setHeld(false)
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
                  'relative grid place-items-center border-2 shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  // Half of each side makes an oval of what is not square.
                  round ? 'rounded-full' : 'rounded-[50%]',
                  !logo && !own && '[&>svg]:size-3.5',
                  own && onMove && 'cursor-grab',
                )}
                style={{
                  ...pinOf(mark, own, logo),
                  left: at?.x,
                  top: at?.y,
                  // A logo is drawn for white, in the dark as well.
                  backgroundColor: logo ? 'white' : markColour(mark, dark),
                  color: markInk(dark),
                  borderColor: logo ? markColour(mark, false) : markInk(dark),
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
                  <MarkPicture
                    mark={mark}
                    size="map"
                    className={cn('size-full', round ? 'rounded-full p-0.5' : 'rounded-[50%]')}
                  />
                )}
                {own && name && (
                  <span
                    className={cn(
                      'absolute whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold',
                      name === 'above' ? 'bottom-full mb-1' : 'top-full mt-1',
                    )}
                    style={{ backgroundColor: drawingColours.selection }}
                  >
                    {mark.name}
                  </span>
                )}
                {!own && name && (
                  <span
                    className={cn(
                      'pointer-events-none absolute w-max max-w-[170px] rounded bg-background/85 px-1 text-xs font-medium text-foreground',
                      name === 'above' ? 'bottom-full mb-0.5' : 'top-full mt-0.5',
                    )}
                  >
                    {mark.name}
                  </span>
                )}
              </button>
            </MarkerContent>
          </MapMarker>
        </Fragment>
      )
    })
}
