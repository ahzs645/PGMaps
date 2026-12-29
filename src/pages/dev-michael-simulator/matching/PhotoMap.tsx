import { useEffect, useMemo, useState } from 'react'
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl'
import { Crosshair, Expand, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapMarker, MarkerContent, useMap, type MapRef } from '@/components/ui/map'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { horizontalView } from './camera'
import { geometryBounds } from '@/lib/geo'
import { replayAt } from '../core/route'
import { towns } from '../chart'
import { type XY } from '../core/observations'
import { stops } from '../core/trip'
import { routeStyle } from '../routeStyle'
import { spotId, type Spot } from './spots'
import { inGrid } from './links'
import type { Elevations } from '../state/trip'

type Mark = { id: string; point: XY; n: number; title: string; on: boolean }
type Props = {
  grid: Elevations | null
  origin: XY
  marks: Mark[]
  time: number
  pose?: PhotoPose
  selected: string
  focusZoom: number
  pending: XY | null
  placing: boolean
  focus: number
  select: (id: string) => void
  spots: readonly Spot[]
  finding: boolean
  find: (point: XY, exact?: string) => void
  put: (point: XY) => void
}
function Features({
  origin,
  focusZoom,
  focus,
  selected,
  marks,
  select,
  spots,
  finding,
  find,
  put,
  time,
  pose,
  pending,
  placing,
}: Omit<Props, 'grid'>) {
  const { map, isLoaded } = useMap()
  const { hfov: field, bearing } = pose ? horizontalView(pose) : { hfov: 0, bearing: 0 }
  const [lng, lat] = origin
  const loc = replayAt(time)
  const pins = useMemo(() => new globalThis.Map(spots.map((s) => [s.id, s])), [spots])
  // Replace the story stops in this map with the actual subject points.
  // A change of frame or heading leaves the source and road tiles alone.
  useEffect(() => {
    if (!map || !isLoaded) return
    map.getSource<GeoJSONSource>('markers')?.setData({
      type: 'FeatureCollection',
      features: spots.map((s) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: s.point },
        properties: {
          kind: s.graphicOnly ? 'graphic' : s.hits.some((h) => h.kind === 'personal') ? 'personal' : 'subject',
        },
      })),
    })
  }, [map, isLoaded, spots])
  const mower: XY = [loc.lng, loc.lat]
  const coincident = marks.some((m) => m.point[0] === loc.lng && m.point[1] === loc.lat)
  const [zoom, setZoom] = useState(9)
  // Keep all the subjects in view until the reviewer zooms in on one.
  // Depend on the four limits so typing or dragging a mark never moves the map.
  const [west, south, east, north] = geometryBounds({
    type: 'MultiPoint',
    coordinates: [
      mower,
      ...marks.map((m) => m.point),
      ...(pose ? [[pose.lng, pose.lat]] : []),
      ...(pending ? [pending] : []),
    ],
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
      let nearest: string | undefined
      let gap = 14
      for (const spot of spots) {
        const d = map.project(spot.point).dist(tile)
        if (d < gap) {
          nearest = spot.id
          gap = d
        }
      }
      if (finding || nearest) find([e.lngLat.lng, e.lngLat.lat], nearest)
    }
    const done = () => setZoom(map.getZoom())
    done()
    const canvas = map.getCanvas()
    canvas.style.cursor = placing || finding ? 'crosshair' : ''
    map.on('click', click)
    map.on('zoomend', done)
    return () => {
      map.off('click', click)
      map.off('zoomend', done)
      canvas.style.cursor = ''
    }
  }, [map, isLoaded, placing, spots, finding, find, put])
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
      {stops.map((stop) => {
        const town = towns[stop.id]
        const pin = pins.get(spotId(stop.point))
        if (
          !town ||
          !pin ||
          Math.hypot(lng - stop.point[0], lat - stop.point[1]) < 0.49 * 2 ** (7 - zoom) ||
          (zoom < 7 && ['minden', 'crystal', 'goldpoint', 'goldfield'].includes(stop.id))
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
              if (!placing) find(pin.point, pin.id)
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
                if (finding && mark.id !== selected && pins.has(spotId(mark.point)))
                  find(mark.point, spotId(mark.point))
                else select(mark.id)
              }}
            >
              {mark.n}
            </button>
          </MarkerContent>
        </MapMarker>
      ))}
      {pose && (
        <MapMarker longitude={pose.lng} latitude={pose.lat} rotation={bearing} rotationAlignment="map">
          <MarkerContent className="pointer-events-none">
            <div
              className="mf-look"
              role="img"
              aria-label={
                'Kept camera direction ' + Math.round(bearing) + '°, field of view ' + Math.round(field) + '°'
              }
              style={{
                backgroundImage:
                  'conic-gradient(from -' +
                  field / 2 +
                  'deg, #7afddd 0deg ' +
                  field +
                  'deg, transparent ' +
                  field +
                  'deg)',
              }}
            />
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
