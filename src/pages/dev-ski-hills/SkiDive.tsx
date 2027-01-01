import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronsDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import { DIVE_LEAST_ZOOM, DIVE_PAUSE_MS, DIVE_WHEEL_PX, downhillBearing, onHill, pushFurther, type Push } from './dive'

/** How far each way the slope is read, metres: about a run's width. */
const SLOPE_REACH = 15
/** The hand-over does not wait longer than this for the camera, which a card or a resize can hold up. */
const LONGEST_DIVE_MS = 3000

/** The map as it stands, for the ride's loading screen; null where the browser will not give it. */
function pictureOf(map: NonNullable<ReturnType<typeof useMap>['map']>): Promise<string | null> {
  return new Promise((done) => {
    // A map's canvas can only be read inside its own frame.
    map.once('render', () => {
      try {
        done(map.getCanvas().toDataURL('image/jpeg', 0.85))
      } catch {
        done(null)
      }
    })
    map.triggerRepaint()
  })
}

/**
 * The way from the map into the ride: a button once single trees stand apart, and the wheel kept turning past the
 * closest zoom. `onDive` frames the place (the page's one camera, `useTerrainFraming`) and starts the ride's files;
 * `onArrive` opens the ride with the map's last picture.
 */
export function SkiDive({
  boundary,
  diving,
  onDive,
  onArrive,
}: {
  boundary: ReadonlyArray<readonly number[]>
  diving: boolean
  onDive: (at: GroundPoint, bearing: number | null) => void
  onArrive: (picture: string | null) => void
}) {
  const { map, isLoaded } = useMap()
  const [offered, setOffered] = useState(false)
  const [share, setShare] = useState(0)
  const push = useRef<Push | null>(null)

  const dive = useCallback(
    (lng: number, lat: number) => {
      if (!map || !onHill(lng, lat, boundary)) return
      // The map answers with the height it draws; the framing raises real metres by the same exaggeration itself.
      const times = map.getTerrain()?.exaggeration ?? 1
      const ground = (east: number, north: number) =>
        (map.queryTerrainElevation([lng + east / (111_320 * Math.cos((lat * Math.PI) / 180)), lat + north / 111_320]) ??
          NaN) / times
      const bearing = downhillBearing({
        north: ground(0, SLOPE_REACH),
        south: ground(0, -SLOPE_REACH),
        east: ground(SLOPE_REACH, 0),
        west: ground(-SLOPE_REACH, 0),
      })
      // The wheel is usually still turning: it must not take the camera back.
      map.scrollZoom.disable()
      onDive([lng, lat, ground(0, 0) || 0], bearing)
    },
    [map, boundary, onDive],
  )

  useEffect(() => {
    if (!map || !isLoaded || diving) return
    const look = () => {
      const { lng, lat } = map.getCenter()
      setOffered(map.getZoom() >= DIVE_LEAST_ZOOM && onHill(lng, lat, boundary))
    }
    look()
    let rest = 0
    const onWheel = (event: WheelEvent) => {
      if (map.getZoom() < map.getMaxZoom() - 0.01) {
        push.current = null
        setShare(0)
        return
      }
      const next = pushFurther(push.current, event.deltaY, event.deltaMode, event.timeStamp)
      push.current = next
      setShare(Math.min(1, next.travel / DIVE_WHEEL_PX))
      window.clearTimeout(rest)
      rest = window.setTimeout(() => setShare(0), DIVE_PAUSE_MS)
      if (next.travel < DIVE_WHEEL_PX) return
      push.current = null
      const box = map.getCanvas().getBoundingClientRect()
      const at = map.unproject([event.clientX - box.left, event.clientY - box.top])
      dive(at.lng, at.lat)
    }
    const canvas = map.getCanvasContainer()
    map.on('moveend', look)
    canvas.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      window.clearTimeout(rest)
      map.off('moveend', look)
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [map, isLoaded, boundary, diving, dive])

  const arrive = useRef(onArrive)
  useEffect(() => {
    arrive.current = onArrive
  })
  useEffect(() => {
    if (!map || !diving) return
    let over = false
    const land = () => {
      if (over) return
      over = true
      void pictureOf(map).then((picture) => arrive.current(picture))
    }
    // The framing starts in an effect of its own, before or after this one.
    const begun = window.setTimeout(() => {
      if (map.isMoving()) map.once('moveend', land)
      else land()
    }, 50)
    const longest = window.setTimeout(land, LONGEST_DIVE_MS)
    return () => {
      over = true
      window.clearTimeout(begun)
      window.clearTimeout(longest)
      map.off('moveend', land)
    }
  }, [map, diving])

  if (!offered || diving) return null
  return (
    <div className="absolute bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_2.5rem)] left-1/2 z-10 -translate-x-1/2">
      <Button
        size="sm"
        variant="outline"
        className="relative overflow-hidden bg-background shadow-sm"
        onClick={() => {
          const { lng, lat } = map!.getCenter()
          dive(lng, lat)
        }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 bg-primary/20 motion-safe:transition-[width]"
          style={{ width: `${share * 100}%` }}
        />
        <ChevronsDown className="relative size-4" aria-hidden="true" />
        <span className="relative">{share > 0 ? 'Keep scrolling to ride from here' : 'Ride from here'}</span>
      </Button>
    </div>
  )
}
