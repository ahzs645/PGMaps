import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Locate, LocateFixed } from 'lucide-react'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { MY_LOCATION } from '@/lib/mapHtml/model'
import { useMap } from './map-context'
import { MapControlButton } from './map-control-button'
import { MapCircleLayer, MapFillLayer } from './map-layers'

interface Fix {
  lng: number
  lat: number
  /** Metres the GPS says it could be off by. */
  accuracy: number
  /** No newer position has come since a failed one. */
  old?: true
}
/** Error codes of `GeolocationPositionError`. */
const DENIED = 1
/** Share of the map's width or height the dot may stray from the middle before the map moves with it. */
const STRAY = 0.25

const at = (geometry: GeoJSON.Geometry): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry }],
})

/** The ground the person could be on. */
function ringOf({ lng, lat, accuracy }: Fix): GeoJSON.Polygon {
  const [x, y] = lngLatToAlbers(lng, lat)
  const turn = (k: number) => (k / 24) * Math.PI
  return {
    type: 'Polygon',
    coordinates: [
      Array.from({ length: 49 }, (_, k) =>
        albersToLngLat(x + accuracy * Math.cos(turn(k)), y + accuracy * Math.sin(turn(k))),
      ),
    ],
  }
}

/**
 * The location button of a map used in the field. It stays on until it is pressed again: a lost signal keeps the last
 * place, greyed, and goes on listening, where the toolkit's own button (`trackLocation`) turns itself off. The map
 * moves with the person until they drag it, and the next press brings it back. A ring shows how far off the GPS may be.
 */
export function MapLocate() {
  const { map, isLoaded } = useMap()
  const [on, setOn] = useState(false)
  const [following, setFollowing] = useState(false)
  const [fix, setFix] = useState<Fix>()
  const [problem, setProblem] = useState('')
  const follow = useRef(false)
  useEffect(() => {
    follow.current = following
  }, [following])

  useEffect(() => {
    if (!on || !map) return
    let first = true
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const next = { lng: coords.longitude, lat: coords.latitude, accuracy: coords.accuracy }
        setFix(next)
        setProblem('')
        if (first) map.flyTo({ center: next, zoom: Math.max(map.getZoom(), 14), duration: 1500 })
        else if (follow.current && !map.isMoving()) {
          const { x, y } = map.project(next)
          const { clientWidth, clientHeight } = map.getContainer()
          if (Math.abs(x / clientWidth - 0.5) > STRAY || Math.abs(y / clientHeight - 0.5) > STRAY)
            map.easeTo({ center: next, duration: 600 })
        }
        first = false
      },
      ({ code }) => {
        if (code === DENIED) {
          setProblem('Location is blocked for this site. Allow it in the browser’s settings.')
          setOn(false)
          setFix(undefined)
          return
        }
        setFix((was) => was && { ...was, old: true })
        setProblem(first ? 'Looking for a GPS signal…' : 'GPS signal lost. This is your last place.')
      },
      { enableHighAccuracy: true, maximumAge: 5000 },
    )
    const dragged = () => setFollowing(false)
    map.on('dragstart', dragged)
    return () => {
      navigator.geolocation.clearWatch(watch)
      map.off('dragstart', dragged)
    }
  }, [on, map])

  // A message that needs nothing done goes on its own.
  useEffect(() => {
    if (!problem || on) return
    const timer = setTimeout(() => setProblem(''), 8000)
    return () => clearTimeout(timer)
  }, [problem, on])

  const dot = useMemo(() => fix && at({ type: 'Point', coordinates: [fix.lng, fix.lat] }), [fix])
  const ring = useMemo(() => fix && at(ringOf(fix)), [fix])
  if (!isLoaded || !('geolocation' in navigator)) return null

  const press = () => {
    if (on && following) {
      setOn(false)
      setFollowing(false)
      setFix(undefined)
      setProblem('')
      return
    }
    setFollowing(true)
    if (on && fix) map?.easeTo({ center: fix, duration: 600 })
    setOn(true)
  }
  const color = fix?.old ? '#64748b' : '#2563eb'
  return (
    <>
      <div className="relative" data-map-control-item="">
        <MapControlButton
          label={on ? (following ? 'Stop following my location' : 'Back to my location') : 'Follow my location'}
          pressed={on}
          onClick={press}
        >
          {on && !fix ? (
            <Loader2 className="size-4 animate-spin" />
          ) : following ? (
            <LocateFixed className="size-4 text-sky-500" />
          ) : (
            <Locate className={on ? 'size-4 text-sky-500' : 'size-4'} />
          )}
        </MapControlButton>
        {problem && (
          <p
            role="status"
            className="absolute right-full top-0 mr-2 w-48 rounded-md border bg-background/95 px-2.5 py-1.5 text-xs shadow-sm"
          >
            {problem}
          </p>
        )}
      </div>
      {ring && (
        <MapFillLayer
          data={ring}
          sourceKey={MY_LOCATION}
          fillColor={color}
          fillOpacity={0.12}
          lineColor={color}
          lineWidth={1}
          lineOpacity={0.6}
          interactive={false}
          layerOrder={90}
        />
      )}
      {dot && (
        <MapCircleLayer
          data={dot}
          sourceKey={MY_LOCATION}
          color={color}
          radius={7}
          strokeColor="#ffffff"
          strokeWidth={2}
          layerOrder={91}
        />
      )}
    </>
  )
}
