import { useEffect, useEffectEvent, type RefObject } from 'react'
import type { MapMouseEvent, MapTouchEvent } from 'maplibre-gl'
import { useAtom, useAtomSet } from '@effect/atom-react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { useRead } from '@/lib/state/web/hooks'
import { markKinds, onFloor, type CampusMark } from './campusMarks'
import { addMark, moveMark, type MarkSpot } from './marksDraft'
import { spotOn } from './markPlace'
import { belowToolbar } from './mobileToolbar'
import type { FloorPicker } from './FloorLayers'
import { OutdoorMarks } from './OutdoorMarks'
import { placesAtom } from './state/places'
import { placeToolAtom } from './state/placeTool'
import { campusAtom } from './state/web'
import type { XY } from './walking'

/** Less than this is a tap that shook, in pixels. */
const STILL = 4
type Screen = { x: number; y: number }

/** Choosing, adding and moving the places on the map while they are edited. */
export default function PlaceEditLayers({
  floors,
  onChoose,
}: {
  floors: RefObject<FloorPicker | null>
  onChoose: () => void
}) {
  const { map, isLoaded } = useMap()
  const { data: desk } = useRead(placesAtom)
  const { data: campus } = useRead(campusAtom)
  const act = useAtomSet(placesAtom)
  const [tool, setTool] = useAtom(placeToolAtom)
  const { tap, id, outdoors, missed } = tool
  const chosen = desk?.marks.find((mark) => mark.id === id)

  function choose(next: string) {
    act('settle')
    setTool((now) => ({ ...now, id: next, adding: undefined, tap: undefined, missed: undefined }))
    onChoose()
  }
  /** Adds a place, or takes the chosen one there. */
  function put(spot: MarkSpot) {
    if (!desk || !tap) return
    if (tap === 'move') {
      if (!chosen) return
      act({ edit: (marks) => moveMark(marks, chosen.id, spot) })
      return choose(chosen.id)
    }
    const { marks, id } = addMark(desk.marks, tap.add, spot)
    act({ edit: () => marks })
    choose(id)
  }
  function tapped(screen: Screen) {
    if (!map || !campus) return
    if (outdoors) {
      const { lng, lat } = map.unproject([screen.x, screen.y])
      return put({ floor: 'outdoors', at: [lng, lat] })
    }
    const spot = floors.current?.spot(screen)
    if (spot) put(spotOn(spot.storey, spot.at, campus.modelRooms))
    else setTool((now) => ({ ...now, missed: true }))
  }
  const click = useEffectEvent((e: MapMouseEvent) => {
    // The markers of the map lie in it, and so do their clicks.
    if (e.originalEvent.target !== map?.getCanvas()) return
    if (tap) return tapped(e.point)
    const mark = floors.current?.mark(e.point)
    if (mark) choose(mark.id)
  })
  /** Takes hold of the chosen place, and says what to do as the pointer moves and lets go. */
  const grab = useEffectEvent((e: MapMouseEvent | MapTouchEvent) => {
    if (tap || !campus || !chosen || !onFloor(chosen)) return undefined
    if ('points' in e ? e.points.length > 1 : e.originalEvent.button !== 0) return undefined
    if (floors.current?.mark(e.point)?.id !== chosen.id) return undefined
    // The map would move with it.
    e.preventDefault()
    const { floor } = chosen
    const from = e.point
    let to: XY | undefined
    return {
      move(point: Screen) {
        if (!to && Math.hypot(point.x - from.x, point.y - from.y) < STILL) return
        to = floors.current?.spot(point, floor)?.at ?? to
        if (to) floors.current?.hold({ ...chosen, at: to })
      },
      drop() {
        if (to) {
          const spot = spotOn(floor, to, campus.modelRooms)
          act({ edit: (marks) => moveMark(marks, chosen.id, spot) })
        }
        // It is let go once the moved one is drawn, or here when it is back where it was.
        setTimeout(() => floors.current?.hold(), to ? 400 : 0)
      },
    }
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    let drag: ReturnType<typeof grab>
    const start = (e: MapMouseEvent | MapTouchEvent) => {
      drag?.drop()
      drag = grab(e)
    }
    const move = (e: MapMouseEvent | MapTouchEvent) => drag?.move(e.point)
    const end = () => {
      drag?.drop()
      drag = undefined
    }
    const tap = (e: MapMouseEvent) => click(e)
    const turn = () => setTool((now) => ({ ...now, bearing: map.getBearing() }))
    turn()
    map.on('click', tap)
    map.on('mousedown', start)
    map.on('touchstart', start)
    map.on('mousemove', move)
    map.on('touchmove', move)
    map.on('rotateend', turn)
    // A mouse can be let go anywhere.
    window.addEventListener('mouseup', end)
    window.addEventListener('touchend', end)
    window.addEventListener('touchcancel', end)
    return () => {
      end()
      map.off('click', tap)
      map.off('mousedown', start)
      map.off('touchstart', start)
      map.off('mousemove', move)
      map.off('touchmove', move)
      map.off('rotateend', turn)
      window.removeEventListener('mouseup', end)
      window.removeEventListener('touchend', end)
      window.removeEventListener('touchcancel', end)
    }
  }, [map, isLoaded, setTool])

  const what = !tap ? '' : tap === 'move' ? (chosen?.name ?? '') : markKinds[tap.add].label
  const ground = outdoors ? 'the ground' : 'the floor'
  return (
    <>
      {desk && (
        <OutdoorMarks
          marks={desk.marks}
          chosen={id}
          passive={!!tap}
          always
          onMark={(mark: CampusMark) => choose(mark.id)}
          onMove={(mark, at) => act({ edit: (marks) => moveMark(marks, mark.id, { floor: 'outdoors', at }) })}
        />
      )}
      {tap && map && (
        <>
          <Plus
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 text-foreground drop-shadow-[0_0_2px_var(--background)]"
          />
          <div
            role="status"
            data-map-chrome
            style={belowToolbar}
            className="absolute inset-x-3 top-16 z-40 mx-auto flex max-w-sm flex-wrap items-center gap-2 rounded-lg border bg-background p-3 text-sm shadow-lg"
          >
            <p className="min-w-0 flex-1 basis-full">
              {missed
                ? 'There is no floor there. Zoom in until the rooms show, then tap the floor.'
                : `${what} · Tap ${ground} where it ${tap === 'move' ? 'goes' : 'is'}.`}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const { clientWidth, clientHeight } = map.getCanvas()
                tapped({ x: clientWidth / 2, y: clientHeight / 2 })
              }}
            >
              Use the middle of the map
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setTool((now) => ({ ...now, tap: undefined, missed: undefined }))
                onChoose()
              }}
            >
              Cancel
            </Button>
          </div>
        </>
      )}
    </>
  )
}
