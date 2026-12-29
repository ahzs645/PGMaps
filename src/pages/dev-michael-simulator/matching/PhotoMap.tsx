import { useEffect, useMemo, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { Crosshair, Expand, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapMarker, MarkerContent, useMap, type MapRef } from '@/components/ui/map'
import { useAtomValue } from '@effect/atom-react'
import { keptCamerasAtom } from '../state/frames'
import { geometryBounds } from '@/lib/geo'
import { replayAt } from '../core/route'
import { towns } from '../chart'
import { matchLabel, type XY } from '../core/observations'
import { stops } from '../core/trip'
import { routeStyle } from '../routeStyle'
import { inGrid } from './links'
import type { Elevations } from '../state/trip'

type Mark = { id: string; point: XY; n: number; title: string; on: boolean }
type Props = {
  grid: Elevations | null
  origin: XY
  marks: Mark[]
  time: number
  src: string
  selected: string
  focusZoom: number
  pending: XY | null
  placing: boolean
  focus: number
  select: (id: string) => void
  go: (time: number, key?: string) => void
  put: (point: XY) => void
}
const withReferences = stops.map((stop) => ({ stop, ref: matchLabel(stop.at, stop.id) })).filter((p) => !!p.ref)
function Features({
  origin,
  focusZoom,
  focus,
  selected,
  marks,
  select,
  go,
  put,
  time,
  src,
  pending,
  placing,
}: Omit<Props, 'grid'>) {
  const { map, isLoaded } = useMap()
  const kept = useAtomValue(keptCamerasAtom)
  const pose = kept.find((p) => p.src === src && p.time === time)?.pose
  const [lng, lat] = origin
  const loc = replayAt(time)
  const mower: XY = [loc.lng, loc.lat]
  const coincident = marks.some((m) => m.point[0] === loc.lng && m.point[1] === loc.lat)
  const [zoom, setZoom] = useState(9)
  // Keep all the subjects in view until the reviewer zooms in on one.
  // Depend on the four limits so typing or dragging a mark never moves the map.
  const [west, south, east, north] = geometryBounds({
    type: 'MultiPoint',
    coordinates: [mower, ...marks.map((m) => m.point)],
  }) ?? [lng, lat, lng, lat]
  useEffect(() => {
    if (!map || !isLoaded) return
    map.resize()
    if (focus > 0) map.jumpTo({ center: [lng, lat], zoom: 14 })
    else if (west !== east || south !== north)
      map.fitBounds([west, south, east, north], {
        padding: { left: 32, right: 60, top: 25, bottom: 53 },
        maxZoom: 14,
        duration: 0,
      })
    else map.jumpTo({ center: [lng, lat], zoom: focusZoom })
  }, [lng, lat, map, isLoaded, focusZoom, focus, west, south, east, north, time])
  useEffect(() => {
    if (!map || !isLoaded) return
    const click = (e: MapMouseEvent) => {
      if (e.originalEvent.target instanceof Element && e.originalEvent.target.closest('.maplibregl-marker')) return
      if (placing) {
        const point: XY = [e.lngLat.lng, e.lngLat.lat]
        if (inGrid(point)) put(point)
        return
      }
      const tile = map.project(e.lngLat)
      const by = withReferences
        .map((p) => ({ ...p, d: map.project(p.stop.point).dist(tile) }))
        .filter((p) => p.d < 14)
        .sort((a, b) => a.d - b.d || Math.abs(a.ref!.time - time) - Math.abs(b.ref!.time - time))
      if (by[0]) {
        const match = matchLabel(time, by[0].stop.id) ?? by[0].ref!
        go(match.time, match.key)
      }
    }
    const done = () => setZoom(map.getZoom())
    done()
    const canvas = map.getCanvas()
    canvas.style.cursor = placing ? 'crosshair' : ''
    map.on('click', click)
    map.on('zoomend', done)
    return () => {
      map.off('click', click)
      map.off('zoomend', done)
      canvas.style.cursor = ''
    }
  }, [map, isLoaded, placing, go, put, time])
  const centres = marks.filter(
    (m, i) =>
      !marks.some(
        (a, j) =>
          j !== i &&
          a.point[0] === m.point[0] &&
          a.point[1] === m.point[1] &&
          (a.id === selected || (m.id !== selected && j < i)),
      ),
  )
  return (
    <>
      {withReferences.map(({ stop, ref }) => {
        const town = towns[stop.id]
        if (
          !town ||
          Math.hypot(lng - stop.point[0], lat - stop.point[1]) < 0.49 * 2 ** (7 - zoom) ||
          (zoom < 7 && ['luning', 'minden', 'crystal', 'goldpoint', 'goldfield'].includes(stop.id))
        )
          return null
        return (
          <MapMarker
            key={stop.id}
            longitude={stop.point[0]}
            latitude={stop.point[1]}
            anchor="left"
            offset={[8, 0]}
            onClick={() => {
              if (!placing) {
                const match = matchLabel(time, stop.id) ?? ref!
                go(match.time, match.key)
              }
            }}
          >
            <MarkerContent>
              <span className="mf-town">{town}</span>
            </MarkerContent>
          </MapMarker>
        )
      })}
      <MapMarker
        key="replay-mower"
        longitude={loc.lng}
        latitude={loc.lat}
        rotation={loc.heading}
        rotationAlignment="map"
      >
        <MarkerContent className="pointer-events-none">
          <div
            className={'mf-mower' + (coincident ? ' shared-point' : '')}
            role="img"
            aria-label="Estimated replay position"
          />
        </MarkerContent>
      </MapMarker>
      {centres.map((mark) => (
        <MapMarker key={mark.id} longitude={mark.point[0]} latitude={mark.point[1]}>
          <MarkerContent>
            <button
              type="button"
              className="mf-pin"
              disabled={placing}
              title={mark.title}
              aria-label={'Map feature ' + mark.n + ' · ' + mark.title}
              aria-pressed={selected === mark.id}
              onClick={(event) => {
                event.stopPropagation()
                select(mark.id)
              }}
            >
              {mark.n}
            </button>
          </MarkerContent>
        </MapMarker>
      ))}
      {pose && (
        <MapMarker longitude={pose.lng} latitude={pose.lat} rotation={pose.bearing} rotationAlignment="map">
          <MarkerContent className="pointer-events-none">
            <div title="Kept camera direction" className="mf-look" />
          </MarkerContent>
        </MapMarker>
      )}
      {pending && (
        <MapMarker longitude={pending[0]} latitude={pending[1]} anchor="bottom">
          <MarkerContent className="pointer-events-none">
            <MapPin fill="#f6b647" color="#171c19" size={32} />
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}

export function PhotoMap({ grid, ...props }: Props) {
  const style = useMemo(() => routeStyle(grid), [grid])
  const [map, bind] = useState<MapRef | null>(null)
  const [failed, fail] = useState(false)
  return (
    <div className="mf-geo" data-many={props.marks.length >= 4 ? 'true' : undefined}>
      {failed ? (
        <p>Map unavailable. Select a named stop to place a mark.</p>
      ) : (
        <Map
          theme="dark"
          styles={style}
          center={props.origin}
          zoom={props.focusZoom}
          maxBounds={[-125, 31, -109, 44]}
          minZoom={4}
          maxZoom={15}
          essentials={false}
          renderWorldCopies={false}
          rtlTextPlugin={false}
          controls={<MapControls showCompass={false} />}
          onCreateError={() => fail(true)}
          onMapCreate={bind}
          containerProps={{ 'aria-label': 'Frame location' }}
        >
          <Features {...props} />
        </Map>
      )}
      {map && (
        <div className="mf-navigate">
          <Button
            size="icon-xs"
            touchSize="sm"
            variant="outline"
            title="Fit the route"
            aria-label="Fit the route"
            onClick={() =>
              map.fitBounds(
                [
                  [-119.95, 35.8],
                  [-115.03, 39.6],
                ],
                { padding: 24, duration: 0 },
              )
            }
          >
            <Expand />
          </Button>
          <Button
            size="icon-xs"
            touchSize="sm"
            variant="outline"
            title="Centre on this mark"
            aria-label="Centre on this mark"
            onClick={() => map.jumpTo({ center: props.pending ?? props.origin, zoom: 14 })}
          >
            <Crosshair />
          </Button>
        </div>
      )}
    </div>
  )
}
