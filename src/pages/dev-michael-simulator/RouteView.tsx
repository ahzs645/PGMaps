import { useAtomValue } from '@effect/atom-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl'
import { placeSource } from './core/placeSources'
import { routeShot } from './core/observations'
import {
  ChartNoAxesCombined,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  Images,
  Crosshair,
  Expand,
  Film,
  Flag,
  MapPin,
  Play,
  Tent,
  Tractor,
  Wrench,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { Map, MapControls, MapMarker, MarkerContent, useMap, type MapRef } from '@/components/ui/map'
import { createTrailCursor } from '@/components/map/useTrailCursor'
import { ProfileMarker, RideProfile } from './RideProfile'
import { distanceOnRide, miles, rideLength } from './core/tripProfile'
import { useElementSize } from '@/hooks/useElementSize'
import { MapTableSwitch } from '@/components/map/MapTableSwitch'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { stops, LAST_STOP } from './core/trip'
import { position } from './core/drive'
import { filmNote } from './core/film'
import { alongLeg, clockText, filmAt, legs, replayAt, stages, type Location } from './core/route'
import { hudAtom } from './state/trip'
import { DashMap, type LiveProps } from './TripScene'
import { IconButton, TaskPractice } from './Dashboard'
import { mapColours, towns } from './chart'
import { routeStyle, stopPins } from './routeStyle'
import { PhotoJournal, PhotoMarkers, useRoutePhotos, type RoutePhotos } from './RoutePhotos'
import { nearbyFrame, spotId, subjectPins, type Sighting } from './matching/spots'
import type { TripController } from './controller'
import './route.css'

const tripBounds: [number, number, number, number] = [-119.87, 35.88, -115.07, 39.56]
const evidence = { Place: 'Mapped place', Inferred: 'Inferred stop', Area: 'Approximate area' }
type TripStop = (typeof stops)[number]
const source = defineTableSource<TripStop>({
  id: 'route',
  label: 'Nevada trip stops',
  color: mapColours.trail,
  rows: stops,
  getRowId: (s) => s.id,
  getRowCenter: (s) => s.point,
  columns: [
    { id: 'time', header: 'Film time', getValue: (s) => clockText(s.at), getSortValue: (s) => s.at, width: 96 },
    { id: 'name', header: 'Stop', getValue: (s) => s.name, width: 204 },
    { id: 'day', header: 'Chapter', getValue: (s) => stages[s.chapter].day, width: 136 },
    { id: 'kind', header: 'Event', getValue: (s) => s.kind, width: 119 },
    { id: 'source', header: 'Map reference', getValue: (s) => placeSource(s.id).label, width: 164 },
    { id: 'location', header: 'Marker', getValue: (s) => evidence[s.evidence], width: 166 },
    { id: 'note', header: 'Film notes', getValue: (s) => s.note, width: 500 },
    { id: 'latitude', header: 'Latitude', type: 'numeric', getValue: (s) => s.point[1] },
    { id: 'longitude', header: 'Longitude', type: 'numeric', getValue: (s) => s.point[0] },
  ],
  exportFileName: 'nevada-reconstructed-stops',
})
const sources = [source]
const stopsByDay = stages.map((ch) => (
  <optgroup key={ch.chapter} label={ch.day + ' · ' + ch.title}>
    {stops.slice(ch.first, ch.last + 1).map((s, i) => (
      <option value={ch.first + i} key={s.id}>
        {clockText(s.at)} · {s.name}
      </option>
    ))}
  </optgroup>
))

function fitTrip(map: MapRef, duration = 0) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  if (w < 95 || h < 50) return
  const top = Math.min(65, Math.floor(h * 0.22))
  const bottom = Math.min(52, Math.floor(h * 0.14))
  const side = Math.min(100, Math.floor(w * 0.21))
  map.fitBounds(tripBounds, { padding: { left: side, right: side + 12, top, bottom }, duration })
}

function Follow({
  loc,
  tracking,
  mark,
  seek,
  select,
  zoom,
  compact,
  photos,
  driver,
  locate,
}: {
  photos: RoutePhotos
  driver: TripController
  locate: (hit: Sighting) => void
  loc: Location
  tracking: boolean
  mark: number
  seek: (time: number) => void
  select: (id: number) => void
  zoom: number
  compact: boolean
}) {
  const { map, isLoaded } = useMap()
  const stop = stops[mark]
  const { visible, index: frames } = photos
  useEffect(() => {
    if (!map || !isLoaded) return
    // Leave the roads, relief and the route on screen. Only the markers change.
    map.getSource<GeoJSONSource>('markers')?.setData(visible ? subjectPins(frames.spots) : stopPins)
  }, [frames, visible, map, isLoaded])
  const { lng, lat, heading, index } = loc
  useEffect(() => {
    if (!map || !isLoaded) return
    const source = map.getSource<GeoJSONSource>('active')
    const leg = legs[index]
    source?.setData(
      !leg.transfer && leg.metres > 1
        ? { type: 'LineString', coordinates: leg.points }
        : { type: 'FeatureCollection', features: [] },
    )
  }, [map, isLoaded, index])
  useEffect(() => {
    if (!map || !isLoaded || !tracking) return
    map.setCenter([lng, lat])
  }, [map, isLoaded, tracking, lng, lat])
  useEffect(() => {
    if (!map || !isLoaded) return
    const click = (e: MapMouseEvent) => {
      if (e.originalEvent.target instanceof Element && e.originalEvent.target.closest('.maplibregl-marker')) return
      const { x, y } = e.point
      const hit = map.queryRenderedFeatures(
        [
          [x - 9, y - 9],
          [x + 9, y + 9],
        ],
        { layers: ['dots', 'shadow'] },
      )
      if (visible) {
        const pins = hit
          .flatMap((h) => {
            const pin = frames.pins.get(h.properties.pin)
            return pin ? [pin] : []
          })
          .sort((a, b) => map.project(a.point).dist(e.point) - map.project(b.point).dist(e.point))
        const shot = pins[0] && nearbyFrame(pins[0].hits, driver.filmTime, driver.frameKey)
        if (shot) {
          locate(shot)
          return
        }
      }
      const nearest = hit
        .filter((h) => !visible && h.layer.id === 'dots' && stops[Number(h.properties.index)])
        .map((h) => Number(h.properties.index))
        .sort((a, b) => map.project(stops[a].point).dist(e.point) - map.project(stops[b].point).dist(e.point))
      if (nearest.length) {
        const same = nearest
          .filter((i) => map.project(stops[i].point).dist(map.project(stops[nearest[0]].point)) < 4)
          .sort((a, b) => a - b)
        select(same[(same.indexOf(mark) + 1) % same.length])
      } else {
        const line = hit.find((h) => h.layer.id === 'shadow')
        if (line) {
          const i = Number(line.properties.index)
          seek(filmAt(i, alongLeg(i, e.lngLat.toArray())))
        }
      }
    }
    const pointer = () => {
      map.getCanvas().style.cursor = 'pointer'
    }
    const leave = () => {
      map.getCanvas().style.cursor = ''
    }
    map.on('click', click)
    map.on('mouseenter', 'dots', pointer)
    map.on('mouseleave', 'dots', leave)
    map.on('mouseenter', 'shadow', pointer)
    map.on('mouseleave', 'shadow', leave)
    return () => {
      map.off('click', click)
      map.off('mouseenter', 'dots', pointer)
      map.off('mouseleave', 'dots', leave)
      map.off('mouseenter', 'shadow', pointer)
      map.off('mouseleave', 'shadow', leave)
    }
  }, [map, isLoaded, mark, select, seek, visible, frames, driver, locate])
  return (
    <>
      {stops.map((s, i) => {
        const town = towns[s.id]
        const pin = frames.pins.get(spotId(s.point))
        if (visible && !pin) return null
        if (
          (visible ? pin?.id === (photos.active && spotId(photos.active.point)) : s.id === stop.id) ||
          !town ||
          zoom < 4.4 ||
          Math.min(
            Math.hypot(s.point[0] - lng, s.point[1] - lat),
            Math.hypot(s.point[0] - stop.point[0], s.point[1] - stop.point[1]),
          ) <
            0.72 * 2 ** (6 - zoom) ||
          (zoom < 7 && ['mina', 'minden', 'crystal', 'goldpoint', 'goldfield'].includes(s.id))
        )
          return null
        const westSide = compact
          ? s.id === 'vegas'
          : ['reno', 'minden', 'hawthorne', 'tonopah', 'goldpoint', 'beatty', 'pahrump'].includes(s.id)
        return (
          <MapMarker
            key={s.id}
            longitude={s.point[0]}
            latitude={s.point[1]}
            onClick={() => {
              const shot = pin && nearbyFrame(pin.hits, driver.filmTime, driver.frameKey)
              if (shot) locate(shot)
              else select(i)
            }}
            anchor={westSide ? 'right' : 'left'}
            offset={[westSide ? -10 : 10, 0]}
          >
            <MarkerContent>
              <span className="ms-place">{town}</span>
            </MarkerContent>
          </MapMarker>
        )
      })}
      {visible ? (
        <PhotoMarkers photos={photos} driver={driver} />
      ) : (
        zoom >= 4.6 && (
          <MapMarker longitude={stop.point[0]} latitude={stop.point[1]} anchor="bottom" offset={[0, -22]}>
            <MarkerContent>
              <button type="button" onClick={() => select(mark)} className="ms-picked">
                {stop.name}
              </button>
            </MarkerContent>
          </MapMarker>
        )
      )}
      <MapMarker longitude={lng} latitude={lat} rotation={heading} rotationAlignment="map">
        <MarkerContent className="pointer-events-none">
          <div className="ms-marker" aria-label="Mower position">
            <span />
          </div>
        </MarkerContent>
      </MapMarker>
    </>
  )
}

export default function RouteView({ driver, grid }: LiveProps) {
  const ui = useAtomValue(hudAtom)
  const photos = useRoutePhotos(ui, driver)
  const { visible, open } = photos
  const loc = ui.replay ? replayAt(ui.time) : position(ui.run)
  const [profile, showProfile] = useState(false)
  const [cursor] = useState(() => createTrailCursor(false))
  const [zoom, setZoom] = useState(6)
  const [tracking, follow] = useState(false)
  const [failed, fail] = useState(false)
  const [selection, pick] = useState<{ id: number; seek: number } | null>(null)
  const picked = selection?.seek === ui.seek ? selection.id : null
  const base = useMemo(() => routeStyle(grid), [grid])
  const mapRef = useRef<MapRef | null>(null)
  const autoFit = useRef(true)
  const host = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(host)
  const short = height > 0 && height < 215
  const tiny = height > 0 && height < 116
  const mark = picked ?? loc.index
  const s = stops[mark]
  const ch = stages[s.chapter]
  const film = ui.replay && picked === null ? filmNote(ui.time) : null
  const cueTime = film?.at ?? s.at
  const shot = routeShot(film ? ui.time : s.at, s.id, !film, driver.frameKey)
  const reference = placeSource(s.id)
  const select = useCallback(
    (id: number) => {
      const stop = stops[id]
      if (!stop) return
      autoFit.current = false
      follow(false)
      pick({ id, seek: ui.seek })
      const map = mapRef.current
      if (map)
        map.easeTo({ center: stop.point, zoom: Math.max(8.2, map.getZoom()), duration: ui.reduceMotion ? 0 : 460 })
    },
    [ui.reduceMotion, ui.seek],
  )
  const seek = useCallback(
    (time: number) => {
      pick(null)
      driver.seek(time)
    },
    [driver],
  )
  const jump = useCallback(
    (time: number) => {
      autoFit.current = false
      follow(true)
      seek(time)
    },
    [seek],
  )
  const locate = useCallback(
    (hit: Sighting) => {
      autoFit.current = false
      follow(false)
      pick(null)
      open(hit)
      const map = mapRef.current
      if (map) map.easeTo({ center: hit.point, zoom: Math.max(11, map.getZoom()), duration: ui.reduceMotion ? 0 : 430 })
    },
    [open, ui.reduceMotion],
  )
  const table = useMapTable({
    sources: visible ? photos.tables : sources,
    selectedRowId: visible ? photos.active?.key : s.id,
    fill: true,
    flyOnSelect: false,
    url: false,
    onSelectRow: (row: TripStop | Sighting) =>
      'key' in row ? locate(row) : select(stops.findIndex((stop) => stop.id === row.id)),
  })
  const camera = (all: boolean) => {
    const map = mapRef.current
    table.close()
    pick(null)
    follow(!all)
    autoFit.current = all
    if (!map) return
    if (all) fitTrip(map, ui.reduceMotion ? 0 : 430)
    else map.jumpTo({ center: [loc.lng, loc.lat], zoom: Math.max(map.getZoom(), 8.2) })
  }
  const sync = (watch: boolean) => {
    if (ui.playing) driver.play()
    seek(cueTime)
    if (watch) {
      driver.map(false)
      driver.play()
    }
  }
  const created = useCallback((map: MapRef) => {
    mapRef.current = map
    const free = () => {
      autoFit.current = false
      follow(false)
    }
    const refit = () => {
      if (autoFit.current) fitTrip(map)
    }
    const manual = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) autoFit.current = false
    }
    map.on('dragstart', free)
    map.on('zoomstart', manual)
    map.on('resize', refit)
    refit()
    return () => {
      map.off('dragstart', free)
      map.off('zoomstart', manual)
      map.off('resize', refit)
      mapRef.current = null
    }
  }, [])
  const Icon = s.kind === 'camp' ? Tent : s.kind === 'repair' ? Wrench : s.kind === 'finish' ? Flag : MapPin
  const level = grid?.at(...s.point)
  const chart = profile && !table.activeSource && grid !== null
  const distance = distanceOnRide(loc)
  return (
    <div className={'ms-route' + (chart ? ' has-profile' : '')}>
      <div className="ms-geography">
        <div className="ms-mapbar">
          <MapTableSwitch table={table} label={visible ? 'Show photo details as' : 'Show stops as'} />
          <div className="ms-map-actions">
            {!failed && (
              <Button
                size="xs"
                variant="ghost"
                aria-label="Photo pins"
                title={visible ? 'Show route stops' : 'Show photo pins'}
                aria-pressed={visible}
                onClick={() => {
                  table.close()
                  photos.setVisible(!visible)
                  if (!visible && picked !== null && shot) {
                    pick(null)
                    driver.seekDetail(shot.time, shot.key)
                  }
                }}
              >
                <Images />
                <span>Photo pins</span>
              </Button>
            )}
            {grid && !table.activeSource && (
              <Button
                size="xs"
                variant="ghost"
                aria-label="Elevation profile"
                title="Elevation profile"
                aria-pressed={profile}
                onClick={() => {
                  showProfile(!profile)
                  void cursor.move(null)
                }}
              >
                <ChartNoAxesCombined />
                <span>Profile</span>
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => camera(true)}
              aria-label="Overview"
              title="Show whole trip"
            >
              <Expand />
              <span>Overview</span>
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => camera(false)}
              aria-label="Follow"
              title="Follow the mower"
              aria-pressed={tracking}
            >
              <Crosshair />
              <span>Follow</span>
            </Button>
            <IconButton title="Close route map" action={() => driver.map(false)}>
              <X />
            </IconButton>
          </div>
        </div>
        <div ref={host} className="ms-map-container" hidden={!!table.activeSource}>
          {failed ? (
            <DashMap driver={driver} grid={grid} full />
          ) : (
            <Map
              theme="dark"
              styles={base}
              bounds={tripBounds}
              fitBoundsOptions={{ padding: 16 }}
              minZoom={3.1}
              maxZoom={14.5}
              maxBounds={[-137, 26, -97, 49]}
              renderWorldCopies={false}
              controls={<MapControls showZoom={!tiny} showCompass={!short} />}
              essentials={{ statusBar: !short }}
              rtlTextPlugin={false}
              onMapCreate={created}
              onMoveEnd={(v) => setZoom(v.zoom)}
              onCreateError={() => fail(true)}
              containerProps={{ 'aria-label': 'Mapped trip from Reno to Las Vegas' }}
            >
              {chart && <ProfileMarker cursor={cursor} />}
              <Follow
                photos={photos}
                driver={driver}
                locate={locate}
                loc={loc}
                compact={width < 475}
                mark={mark}
                tracking={tracking}
                select={select}
                seek={seek}
                zoom={zoom}
              />
            </Map>
          )}
        </div>
        {table.activeSource && <div className="ms-trip-table">{table.layout.bottomPane}</div>}
        {chart && <RideProfile cursor={cursor} distance={distance} grid={grid} jump={jump} />}
        <div className="ms-map-legend">
          <span>
            <i />
            {visible ? 'Subject' : 'Stop'}
          </span>
          <span>
            <i className={visible ? 'graphic' : 'camp'} />
            {visible ? 'Map or caption' : 'Camp'}
          </span>
          <span>
            <i className={visible ? 'personal' : 'repair'} />
            {visible ? 'Your mark' : 'Repair'}
          </span>
          <span>
            <i className="transfer" />
            Transfer / edit
          </span>
          <span className="ms-credits">
            <a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noreferrer">
              USGS 3DEP
            </a>{' '}
            ·{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              © OpenStreetMap contributors
            </a>
          </span>
        </div>
      </div>
      <aside
        key={visible ? 'frames' : 'stops'}
        className="ms-journal"
        aria-label={visible ? 'Route photos' : 'Route stops'}
      >
        {visible ? (
          <PhotoJournal photos={photos} driver={driver} locate={locate} showStrip={!ui.panel} />
        ) : (
          <>
            <div className="ms-route-header">
              <div className="ms-eyebrow">
                <b>Nevada</b>
                <span>
                  {stops.length} stops · {stages.length} chapters
                </span>
              </div>
              <h2>Reno to Las Vegas</h2>
              <p>Reconstructed route · For simulation only</p>
            </div>
            <div className="ms-find">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Previous stop"
                disabled={mark <= 0}
                onClick={() => select(mark - 1)}
              >
                <ArrowLeft />
              </Button>
              <StyledSelect
                value={String(mark)}
                aria-label="Find a stop"
                searchPlaceholder="Find a town, camp or repair"
                onValueChange={(i) => select(Number(i))}
                className={FORM_ROW_INPUT_CLASS + ' min-w-0 flex-1'}
              >
                {stopsByDay}
              </StyledSelect>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Next stop"
                disabled={mark >= LAST_STOP}
                onClick={() => select(mark + 1)}
              >
                <ArrowRight />
              </Button>
            </div>
            <div className="ms-stop">
              <div className="ms-tag">
                <Icon />
                {film?.day ?? ch.day} · {s.kind} <span>{clockText(cueTime)}</span>
              </div>
              <h3>{film?.title ?? s.name}</h3>
              <p>{film?.note ?? s.note}</p>
              <Button
                variant="ghost"
                size="xs"
                className="ms-sync"
                onClick={() => driver.frames(shot?.time ?? cueTime, false, shot?.key)}
              >
                <Images />
                {film?.held ? 'Frames at map point' : 'View linked frames'}
              </Button>
              <div className="ms-facts">
                <b>{film?.held ? 'Last map point' : evidence[s.evidence]}</b>
                <span>
                  {s.point[1].toFixed(2)}° N · {Math.abs(s.point[0]).toFixed(2)}° W
                </span>
                {level !== undefined && <span>~{Math.round(level / 10) * 10} m</span>}
                <a className="ms-map-source" target="_blank" href={reference.url} rel="noreferrer">
                  Map reference · {reference.label}
                  <ArrowUpRight size={13} />
                </a>
              </div>
              {s.kind === 'camp' && <p className="ms-estimate">Camp area only. The exact tent site is unknown.</p>}
              {picked !== null && picked !== loc.index && (
                <Button size="xs" variant="ghost" className="ms-sync" onClick={() => camera(false)}>
                  Follow current position
                </Button>
              )}
              <div className="ms-stop-buttons">
                <Button variant="ghost" className="ms-primary" onClick={() => driver.practice(mark)}>
                  <Tractor />
                  Practice leg
                </Button>
                <Button variant="outline" onClick={() => sync(true)}>
                  <Play />
                  Watch in 3D
                </Button>
                <TaskPractice driver={driver} index={mark} />
                <Button variant="ghost" onClick={() => sync(false)}>
                  <Film />
                  Seek {clockText(cueTime)}
                </Button>
              </div>
            </div>
          </>
        )}
        <div className="ms-route-footer">
          <div>
            <b>{ui.replay ? 'Replay' : 'Drive paused'}</b> · {loc.stop.name}
          </div>
          <p>
            About {miles(distance)} of {miles(rideLength)} reconstructed. The film estimates 700 miles. Cuts and truck
            transfers are excluded from this profile.
          </p>
          <p>Not on a mapped trail. These lines connect approximate locations and are unsuitable for navigation.</p>
        </div>
      </aside>
    </div>
  )
}
