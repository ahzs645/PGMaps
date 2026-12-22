import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { Compass, Layers, Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react'
import { Map, MapMarker, MarkerContent, type MapRef } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapEffects, type MapEffect } from '@pgmaps/geo-toolkit/map/map-effects'
import {
  glowingLine,
  lightBeam,
  marchingLine,
  pulseAt,
  rangeRing,
  smokePlume,
  sweepBand,
  vehicleAt,
  windStreaks,
} from '@pgmaps/geo-toolkit/map/map-effect-drawings'
import { MapSpotlight } from '@pgmaps/geo-toolkit/map/map-spotlight'
import {
  bearingTo,
  lineBetween,
  lineLength,
  nearestOnLine,
  pointOnBearing,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { missionAt } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { formatReading, levelColors, levelWords, lineOf, type Point, type TwinCondition, type TwinSite } from './model'
import { ConditionIcon, LevelBadge, Spark } from './parts'
import { missionRunning, useTwin, type Live } from './store'
import { GroundLayers } from './GroundLayers'
import type { Stretch, Vehicle } from './modelLayers'
import { satelliteRelief as styles } from './styles'
import { framedPose, runFlight, supportPose } from './flight'

const TwinModels = lazy(() => import('./TwinModels'))

const lineData = (paths: readonly (readonly Point[])[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: paths.map((path) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: path.map((point) => [...point]) },
  })),
})
const areaData = (rings: readonly (readonly Point[])[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: rings
    .filter((ring) => ring.length > 3)
    .map((ring) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [ring.map((point) => [...point])] },
    })),
})
/** How far either side of its place a condition threatens its line, metres, by kind. */
const reaches: Partial<Record<TwinCondition['kind'], number>> = {
  fire: 2500,
  rupture: 700,
  digging: 260,
  erosion: 260,
  slope: 260,
  clearance: 260,
}
function stretchOf(site: TwinSite, item: TwinCondition): Omit<Stretch, 'color'> | null {
  const line = lineOf(site, item.asset)
  const reach = reaches[item.kind]
  if (!line || (!item.stretch && !reach)) return null
  if (item.stretch) return { line: line.id, from: item.stretch[0], to: item.stretch[1] }
  const { along, distance } = nearestOnLine(item.point, line.path)
  // A slope above an access road, say, is the line's condition but not on the line.
  if (item.kind !== 'fire' && distance > 1200) return null
  return { line: line.id, from: Math.max(0, along - reach!), to: Math.min(lineLength(line.path), along + reach!) }
}
/** Hours ahead the fire's edge is drawn for. */
const aheadHours = [1, 3, 6, 12, 24]
const ringLabel = (metres: number) => (metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`)

/** Tags near each other on screen would cover each other: shows the worst, and the rest once there is room. */
function useTagRows(
  map: MapRef | null,
  lives: Live[],
  selected: string | null,
  names: readonly { name: string; point: Point }[],
) {
  const [hidden, setHidden] = useState<string[]>([])
  useEffect(() => {
    if (!map) return
    const place = () => {
      const taken: [number, number][] = []
      const order = [...lives].sort(
        (a, b) =>
          Number(b.condition.id === selected) - Number(a.condition.id === selected) ||
          b.likelihood * b.condition.consequence - a.likelihood * a.condition.consequence,
      )
      const out: string[] = []
      for (const { condition } of order) {
        const { x, y } = map.project(condition.point)
        if (taken.some(([left, top]) => Math.abs(left - x) < 148 && Math.abs(top - y) < 40)) out.push(condition.id)
        else taken.push([x, y])
      }
      // Place names give way to tags, which stand above their point, and to each other.
      const written: [number, number][] = []
      for (const { name, point } of names) {
        const { x, y } = map.project(point)
        const hit =
          taken.some(([left, top]) => Math.abs(left - x) < 160 && y - top < 26 && top - y < 78) ||
          written.some(([left, top]) => Math.abs(left - x) < 190 && Math.abs(top - y) < 34)
        if (hit) out.push(name)
        else written.push([x, y])
      }
      setHidden((old) => (old.join() === out.join() ? old : out))
    }
    place()
    map.on('moveend', place)
    map.on('idle', place)
    return () => {
      map.off('moveend', place)
      map.off('idle', place)
    }
  }, [map, lives, selected, names])
  return hidden
}

/** The camera that holds a turned and tilted outline. `cameraForBounds` frames its box, which a long valley half fills. */
function frameSite(
  map: MapRef,
  ring: readonly Point[],
  bearing: number,
  room: { left: number; right: number; top: number; bottom: number },
) {
  const angle = (bearing * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const turned = ring.map(([lng, lat]) => {
    const { x, y } = maplibregl.MercatorCoordinate.fromLngLat([lng, lat])
    return [x * cos + y * sin, y * cos - x * sin]
  })
  const [xs, ys] = [turned.map((point) => point[0]), turned.map((point) => point[1])]
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const { clientWidth, clientHeight } = map.getContainer()
  const [wide, tall] = [clientWidth - room.left - room.right - 40, clientHeight - room.top - room.bottom - 30]
  // Tilted 50 degrees, the ground is foreshortened to 0.64 and its near end drawn larger than its far one.
  const size = Math.min(Math.max(120, wide) / (east - west), Math.max(120, tall) / ((south - north) * 0.72)) * 0.9
  const [x, y] = [(west + east) / 2, (north + south) / 2]
  const { lng, lat } = new maplibregl.MercatorCoordinate(x * cos - y * sin, x * sin + y * cos).toLngLat()
  return { center: [lng, lat] as Point, zoom: Math.log2(size / 512) }
}

export type MapFilter = string | null

export function TwinMap({
  onMap,
  padding,
  filter,
  hidden,
  steer,
}: {
  onMap: (map: MapRef | null) => void
  padding: { left: number; right: number; top: number; bottom: number }
  filter: MapFilter
  /** Another page covers the map: keep it, but stop drawing. */
  hidden: boolean
  /** Whether the camera follows what is selected. */
  steer: boolean
}) {
  const state = useTwin()
  const {
    site,
    asset,
    condition,
    time,
    page,
    simulating,
    effects,
    tower,
    towerView,
    setEffects,
    items,
    missions,
    go,
    live,
    setTowerView,
  } = state
  const [map, setMap] = useState<MapRef | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [pins, setPins] = useState<string[]>([])
  const [layersOpen, setLayersOpen] = useState(false)
  const [layers, setLayers] = useState<{
    lines: boolean
    models: boolean
    conditions: boolean
    reports: boolean
    contours: boolean
    /** The fire's final edge; null leaves it to the place. */
    edge: boolean | null
  }>({ lines: true, models: true, conditions: true, reports: false, contours: true, edge: null })
  const orbit = useRef(true)

  const take = useCallback(
    (next: MapRef | null) => {
      setMap(next)
      onMap(next)
    },
    [onMap],
  )

  // Fly to what is chosen: the condition, the asset, or the whole site.
  const target = condition ?? asset
  const key = `${site.id}:${condition?.id ?? asset?.id ?? ''}:${simulating}:${!tower}`
  const [first, setFirst] = useState(true)
  const { left, right, top, bottom } = padding
  useEffect(() => {
    if (!map || !steer || tower) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const close = condition && ['digging', 'clearance', 'erosion', 'slope'].includes(condition.kind)
    const small = map.getContainer().clientWidth < 700
    const whole = frameSite(map, site.aoi, site.bearing, padding)
    const zoom = condition ? (close ? 14.6 : condition.kind === 'fire' ? 11.9 : 12.4) : asset ? 12.3 : whole.zoom
    const view = {
      center: target?.point ?? whole.center,
      zoom: small && target ? zoom - 0.6 : zoom,
      pitch: condition ? 58 : asset ? 56 : 50,
      bearing: site.bearing,
      padding: { left, right, top, bottom },
    }
    if (first || reduced) map.jumpTo(view)
    else map.flyTo({ ...view, duration: 2200, curve: 1.25 })
    setFirst(false)
    // `key` stands for what is chosen; a panel opening moves the frame on its own below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, steer])
  useEffect(() => {
    if (map && !map.isMoving() && steer) map.easeTo({ padding: { left, right, top, bottom }, duration: 350 })
  }, [map, left, right, top, bottom, steer])

  // At a tower the camera stands beside it, or flies on along the line until the viewer takes it.
  const supports = tower?.supports
  const { flight, side } = towerView
  const flying = useRef(flight)
  useEffect(() => {
    flying.current = flight
  })
  useEffect(() => {
    if (!map || !steer || !tower || flying.current) return
    const pose = framedPose(map, supportPose(tower.supports.route, tower.index, side), { left, right, top, bottom })
    const view = { ...pose, padding: { left, right, top, bottom } }
    if (first || window.matchMedia('(prefers-reduced-motion: reduce)').matches) map.jumpTo(view)
    else map.flyTo({ ...view, duration: 1800, curve: 1.2 })
    setFirst(false)
    // The frame follows a panel opening by itself, above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, steer, tower, side])
  const lineId = tower?.line.id
  useEffect(() => {
    if (!map || !supports || !flight) return
    return runFlight(
      map,
      supports.route,
      { kind: flight, from: tower!.index, side },
      { left, right, top, bottom },
      (index) => go({ tower: `${lineId}:${index}`, quiet: true }),
      () => setTowerView((old) => ({ ...old, flight: null })),
    )
    // The flight leads the chosen tower on, so it does not start over when that changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, supports, flight, side])

  // A slow turn round the asset while simulating, until the viewer takes the camera.
  useEffect(() => {
    if (!map || !simulating || !effects || hidden) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    orbit.current = true
    let frame = 0
    let last = performance.now()
    const stop = () => {
      orbit.current = false
    }
    const canvas = map.getCanvasContainer()
    canvas.addEventListener('pointerdown', stop)
    canvas.addEventListener('wheel', stop, { passive: true })
    const turn = (now: number) => {
      const step = Math.min(60, now - last) / 1000
      last = now
      if (!orbit.current) return
      if (!map.isMoving() && !document.hidden) map.setBearing(map.getBearing() + step * 2.2)
      frame = requestAnimationFrame(turn)
    }
    frame = requestAnimationFrame(turn)
    return () => {
      cancelAnimationFrame(frame)
      canvas.removeEventListener('pointerdown', stop)
      canvas.removeEventListener('wheel', stop)
    }
  }, [map, simulating, effects, hidden, key])

  const lives = useMemo(() => site.conditions.map((item) => live(item)), [site, live])
  const shown = lives.filter(({ condition: item }) =>
    simulating && condition ? item === condition : !filter || item.kind === filter,
  )
  const names = useMemo(
    () => [
      ...(condition || asset || page !== 'control'
        ? []
        : state.twin.assets
            .filter((item) => item.site === site.id)
            .map((item) => ({ name: item.name, detail: item.tags[0], point: item.point }))),
      ...(site.plant?.places ?? []).map((item) => ({
        name: item.name,
        detail: 'Buildings and tanks as mapped',
        point: item.point,
      })),
    ],
    [state.twin, site, condition, asset, page],
  )
  const overlapped = useTagRows(map, shown, condition?.id ?? null, names)

  const pipes = useMemo(
    () => lineData(site.lines.filter((line) => line.kind === 'pipe').map((line) => line.path)),
    [site],
  )
  const power = useMemo(
    () => lineData(site.lines.filter((line) => line.kind === 'power').map((line) => line.path)),
    [site],
  )
  const chosen = useMemo(() => {
    const id = condition?.asset ?? asset?.id
    return lineData(site.lines.filter((line) => line.asset === id && id).map((line) => line.path))
  }, [site, condition, asset])
  const river = useMemo(() => lineData(site.river), [site])

  // Half-hour steps are finer than the outline can show, and spare rebuilding it on every played frame.
  const fireHour = Math.round(time * 2) / 2
  const fire = useMemo(
    () =>
      site.fire
        ? { ring: site.fire.outlineAt(fireHour, items), points: site.fire.pointsAt(Math.min(0, fireHour)) }
        : null,
    [site, fireHour, items],
  )
  const fireArea = useMemo(() => areaData(fire ? [fire.ring] : []), [fire])
  const ahead = useMemo(
    () =>
      site.fire && condition?.kind === 'fire'
        ? lineData(aheadHours.map((hours) => site.fire!.outlineAt(Math.max(0, fireHour) + hours, items)))
        : lineData([]),
    [site, condition, fireHour, items],
  )
  const recorded = useMemo(
    () => (site.fire && time > 0 ? site.fire.pointsAt(fireHour).map(([lng, lat]): Point => [lng, lat]) : []),
    [site, time, fireHour],
  )
  const dots = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: recorded.map((point) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: point },
      })),
    }),
    [recorded],
  )
  const reports = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: site.incidents.map((item) => ({
        type: 'Feature',
        properties: { id: item.id, reported: item.reported },
        geometry: { type: 'Point', coordinates: item.point },
      })),
    }),
    [site],
  )

  const perimeter = site.fire?.perimeter
  const edge = Boolean(perimeter && (layers.edge ?? perimeter.shown ?? false))
  const edges = useMemo(() => lineData(perimeter?.rings ?? []), [perimeter])
  const station = site.stations[0]
  const wind = valueAt(station.wind, time)
  const windTo = (valueAt(station.windFrom, time) + 180) % 360
  const rain = valueAt(station.rain, time)
  const worst = lives.filter(({ level }) => level === 'high')
  const running = missions.filter((item) => item.site === site.id && missionRunning(item))
  const danger = JSON.stringify(
    lives.flatMap(({ condition: item, level }) => {
      const stretch = level === 'low' ? null : stretchOf(site, item)
      return stretch ? [{ ...stretch, color: levelColors[level] }] : []
    }),
  )
  const stretches = useMemo(
    () =>
      (JSON.parse(danger) as Stretch[]).sort(
        (a, b) => Number(b.color === levelColors.high) - Number(a.color === levelColors.high),
      ),
    [danger],
  )
  const scene = useMemo(
    () => ({
      site,
      stretches,
      tower,
      gaps: towerView.gaps,
      onTower: (line: string, index: number) => {
        setTowerView((old) => ({ ...old, flight: null }))
        go({ page: 'control', tower: `${line}:${index}` })
      },
    }),
    [site, stretches, tower, towerView.gaps, go, setTowerView],
  )
  const vehicles = useMemo(
    (): Vehicle[] => [
      ...missions
        .filter((item) => item.site === site.id && missionRunning(item))
        .flatMap((mission): Vehicle[] => {
          const { position, bearing } = missionAt(mission.phases, mission.elapsed!)
          return position
            ? [{ kind: mission.kind === 'drone' ? 'drone' : 'pickup', point: position as Point, bearing: bearing ?? 0 }]
            : []
        }),
      ...site.conditions
        .filter((item) => item.kind === 'digging')
        .map((item): Vehicle => {
          const pipe = nearestOnLine(item.point, lineOf(site, item.asset)!.path)
          return { kind: 'excavator', point: item.point, bearing: bearingTo(item.point, pipe.point) }
        }),
    ],
    [missions, site],
  )
  const front = condition?.kind === 'fire' ? frontOf(condition.asset) : null
  function frontOf(id: string) {
    const line = lineOf(site, id)!.path
    // Where the line and the fire's edge are closest now.
    const near = (fire?.ring ?? []).reduce<{ point: Point; onto: Point; distance: number } | null>((best, point) => {
      const onto = nearestOnLine(point, line)
      return !best || onto.distance < best.distance ? { point, onto: onto.point, distance: onto.distance } : best
    }, null)
    return near && near.distance > 0 ? near : null
  }

  // How far along the line of approach the fire is at each hour, dropping hours too close to read apart.
  const aheadLabels: { hours: number; point: Point }[] = []
  if (front && site.fire) {
    const heading = bearingTo(front.point, front.onto)
    let last = 0
    for (const hours of aheadHours) {
      const ring = site.fire.outlineAt(Math.max(0, fireHour) + hours, items)
      const reach = Math.max(...ring.map((point) => reachAlong(front.point, point, heading)))
      if (reach < last + 380 || reach > front.distance - 300) continue
      last = reach
      aheadLabels.push({ hours, point: pointOnBearing(front.point, heading, reach) as Point })
    }
  }

  const drawings = useMemo(() => {
    const list: MapEffect[] = []
    const weather = page === 'weather'
    if (weather) list.push(windStreaks({ bearing: windTo, speed: Math.max(4, wind), rain }))
    else if (rain > 0.4) list.push(windStreaks({ bearing: windTo, speed: Math.min(12, wind), rain: rain * 0.6 }))
    if (page === 'ground' || page === 'vegetation' || tower) return list
    if (fire && time < 60) {
      // A made-up fire has no hotspots, so its smoke comes off its drawn edge.
      const smoke = fire.points.length
        ? fire.points.slice(-220).map(([lng, lat, frp]) => ({ point: [lng, lat] as Point, strength: frp / 40 }))
        : fire.ring.filter((_, i) => i % 6 === 0).map((point) => ({ point, strength: 0.4 }))
      list.push(
        smokePlume(
          smoke.map(({ point, strength }) => ({ point, strength: Math.min(1, strength) })),
          { bearing: windTo, speed: wind },
        ),
      )
    }
    // The gas burned from the start; how long it kept burning is not on record here, so the plume is only for now.
    const burst = site.conditions.find((item) => item.kind === 'rupture')
    if (burst && time > -0.6 && time < 3)
      list.push(smokePlume(Array(24).fill({ point: burst.point, strength: 1 }), { bearing: windTo, speed: wind }))
    for (const { condition: item, level } of worst) {
      const color = levelColors[level]
      const stretch = stretchOf(site, item)
      if (stretch) {
        const { path } = site.lines.find((line) => line.id === stretch.line)!
        list.push(glowingLine(lineBetween(path, stretch.from, stretch.to), color))
      }
      if (item.kind === 'digging' || item.kind === 'rupture')
        list.push(lightBeam(item.point, color, item.id === condition?.id ? 150 : 84))
      list.push(pulseAt(item.point, color))
    }
    if (front) list.push(marchingLine([front.point, front.onto], { dash: [2, 5], speed: 16 }))
    const ringed = simulating || (asset && !condition)
    if (ringed) {
      const middle = (condition ?? asset ?? { point: site.center }).point
      const radius = asset?.ring ?? twinRing(condition?.kind)
      list.push(rangeRing(middle, radius, { label: ringLabel }))
    }
    if (condition?.kind === 'rupture')
      list.push(rangeRing(condition.point, 2000, { label: ringLabel, arcs: false, color: levelColors.high }))
    for (const mission of running) {
      const path = mission.phases.flatMap((phase) => phase.path ?? [])
      const place = missionAt(mission.phases, mission.elapsed!)
      list.push(marchingLine(path, { opacity: 0.55, width: 1.2 }))
      if (place.position && !layers.models) list.push(vehicleAt(place.position as Point, place.bearing ?? 0))
    }
    if (!condition && !asset && page === 'control') list.push(sweepBand(site.aoi, { period: 11 }))
    return list
    // `worst`, `running` and `front` are rebuilt each render from the values listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, windTo, wind, rain, fire, time, site, condition, asset, simulating, lives, missions, tower, layers.models])

  const zoomBy = (step: number) => map?.easeTo({ zoom: map.getZoom() + step, duration: 250 })
  const showsTags = layers.conditions && !tower && (page === 'control' || page === 'weather')
  return (
    <div className="tw-map" inert={hidden} aria-hidden={hidden}>
      <Map
        ref={take}
        center={site.center}
        zoom={site.zoom}
        pitch={50}
        bearing={site.bearing}
        canvasContextAttributes={{ antialias: true }}
        controls={null}
        showLoadingOverlay={false}
        minZoom={7}
        maxZoom={18}
        maxPitch={74}
        styles={styles}
        theme="dark"
      >
        <MapSpotlight ring={site.aoi} />
        {(page === 'ground' || layers.contours) && <GroundLayers classes={page === 'ground'} />}
        {fire && (
          <>
            <MapFillLayer
              data={fireArea}
              sourceKey="fire"
              fillColor="#3a0f08"
              fillOpacity={0.5}
              lineColor="#ff7a45"
              lineWidth={1.6}
              lineOpacity={0.95}
              interactive={false}
            />
            <MapLineLayer
              data={ahead}
              sourceKey="fire-ahead"
              color="#ffd0a8"
              width={1.2}
              opacity={0.7}
              interactive={false}
            />
            <MapCircleLayer
              data={dots}
              sourceKey="fire-recorded"
              color="#ffe2b8"
              radius={2}
              opacity={0.85}
              strokeWidth={0}
            />
          </>
        )}
        <MapLineLayer data={river} sourceKey="river" color="#7db9e8" width={1.6} opacity={0.75} interactive={false} />
        {layers.lines && (
          <>
            <MapLineLayer
              data={power}
              sourceKey="power"
              color="#fff3cf"
              width={5}
              blur={5}
              opacity={0.35}
              interactive={false}
            />
            <MapLineLayer
              data={power}
              sourceKey="power"
              color="#fff6de"
              width={layers.models ? 1 : 1.5}
              opacity={layers.models ? 0.45 : 0.95}
              interactive={false}
            />
            <MapLineLayer
              data={pipes}
              sourceKey="pipes"
              color="#f7a8c4"
              width={6}
              blur={5}
              opacity={0.35}
              interactive={false}
            />
            <MapLineLayer data={pipes} sourceKey="pipes" color="#ffc4d8" width={2} opacity={0.95} interactive={false} />
            <MapLineLayer
              data={chosen}
              sourceKey="chosen"
              color="#ffffff"
              width={layers.models ? 2 : 3}
              opacity={layers.models ? 0.5 : 0.95}
              interactive={false}
            />
          </>
        )}
        {layers.reports && site.incidents.length > 0 && (
          <MapCircleLayer
            data={reports}
            sourceKey="reports"
            color="#0c0c0c"
            radius={4}
            opacity={0.9}
            strokeColor="#ffffff"
            strokeWidth={1.4}
          />
        )}
        {edge && (
          <MapLineLayer
            data={edges}
            sourceKey="fire-edge"
            color="#ffe9d6"
            width={1.6}
            opacity={0.85}
            dashArray={[3, 2]}
            interactive={false}
          />
        )}
        {layers.models && layers.lines && (
          <Suspense fallback={null}>
            <TwinModels scene={scene} vehicles={vehicles} trees={towerView.trees} flying={flight === 'spans'} />
          </Suspense>
        )}
        <MapEffects effects={drawings} paused={!effects || hidden} />
        {showsTags &&
          shown.map((item) => (
            <Tag
              key={item.condition.id}
              item={item}
              dot={overlapped.includes(item.condition.id) && condition?.id !== item.condition.id}
              selected={condition?.id === item.condition.id}
              open={hovered === item.condition.id || pins.includes(item.condition.id)}
              pinned={pins.includes(item.condition.id)}
              onHover={setHovered}
              onPin={(id) => setPins((old) => (old.includes(id) ? old.filter((pin) => pin !== id) : [...old, id]))}
              onOpen={() => go({ condition: item.condition.id, asset: null })}
              onAcknowledge={() => state.decide(item.condition.id, 'acknowledged')}
              acknowledged={state.decisionOf(item.condition.id) !== 'open'}
            />
          ))}
        {front && front.distance > 150 && (
          <MapMarker
            longitude={front.onto[0]}
            latitude={front.onto[1]}
            anchor="left"
            offset={[14, 26]}
            opacityWhenCovered="1"
          >
            <MarkerContent className="tw-measure">
              <b>{(front.distance / 1000).toFixed(1)} km</b> front to the line
            </MarkerContent>
          </MapMarker>
        )}
        {aheadLabels.map(({ hours, point }) => (
          <MapMarker key={hours} longitude={point[0]} latitude={point[1]} anchor="bottom" opacityWhenCovered="1">
            <MarkerContent className="tw-ahead">+{hours} h</MarkerContent>
          </MapMarker>
        ))}
        {tower && (
          <MapMarker
            longitude={tower.supports.route[tower.index].point[0]}
            latitude={tower.supports.route[tower.index].point[1]}
            anchor="top"
            opacityWhenCovered="1"
          >
            <MarkerContent className="tw-measure">
              <b>{tower.supports.name(tower.index)}</b>
            </MarkerContent>
          </MapMarker>
        )}
        {!tower &&
          names
            .filter(({ name }) => !overlapped.includes(name))
            .map(({ name, detail, point }) => (
              <MapMarker
                key={name}
                longitude={point[0]}
                latitude={point[1]}
                anchor="top"
                offset={[0, 26]}
                opacityWhenCovered="1"
              >
                <MarkerContent className="tw-name">
                  {name}
                  <small>{detail}</small>
                </MarkerContent>
              </MapMarker>
            ))}
        {condition?.kind === 'digging' && <DigLabel metres={condition.series[0][1]} point={condition.point} />}
      </Map>
      <div className="tw-tools" role="group" aria-label="Map tools">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1)}>
          <Plus size={15} />
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(-1)}>
          <Minus size={15} />
        </button>
        <button type="button" aria-label="Face north" onClick={() => map?.easeTo({ bearing: 0, duration: 500 })}>
          <Compass size={15} />
        </button>
        <button
          type="button"
          aria-label="Reset view"
          onClick={() =>
            map?.flyTo({
              center: target?.point ?? (map ? frameSite(map, site.aoi, site.bearing, padding).center : site.center),
              zoom: target ? 12.4 : frameSite(map, site.aoi, site.bearing, padding).zoom,
              pitch: 50,
              bearing: site.bearing,
              duration: 900,
            })
          }
        >
          <RotateCcw size={14} />
        </button>
        <button
          type="button"
          aria-label={effects ? 'Pause animation' : 'Play animation'}
          aria-pressed={!effects}
          onClick={() => setEffects(!effects)}
        >
          {effects ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button type="button" aria-label="Layers" aria-expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}>
          <Layers size={14} />
        </button>
        {layersOpen && (
          <div className="tw-layers tw-card">
            {(
              [
                ['lines', 'Pipelines and power lines'],
                ['models', '3D models'],
                ['conditions', 'Condition tags'],
                ['contours', 'Contour lines'],
                ['reports', 'Later incident reports'],
              ] as const
            ).map(([id, label]) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={layers[id]}
                  onChange={() => setLayers((old) => ({ ...old, [id]: !old[id] }))}
                />
                {label}
              </label>
            ))}
            {perimeter && (
              <label>
                <input type="checkbox" checked={edge} onChange={() => setLayers((old) => ({ ...old, edge: !edge }))} />
                {perimeter.label}
              </label>
            )}
            {layers.models && (
              <p>
                Models are drawn larger than life until you zoom in. Pipes are buried; here they float over their route.
              </p>
            )}
            {recorded.length > 0 && <p>Pale dots are hotspots recorded by satellite up to the time shown.</p>}
          </div>
        )}
      </div>
    </div>
  )
}

const twinRing = (kind?: string) =>
  kind === 'fire' ? 4000 : kind === 'river' || kind === 'rain' || kind === 'wind' ? 2500 : 900
/** How far `to` is from `from` along a bearing, metres; nothing for points off to the side. */
function reachAlong(from: Point, to: Point, bearing: number) {
  const east = (to[0] - from[0]) * 111_320 * Math.cos((from[1] * Math.PI) / 180)
  const north = (to[1] - from[1]) * 110_540
  const angle = (bearing * Math.PI) / 180
  const along = east * Math.sin(angle) + north * Math.cos(angle)
  const side = Math.abs(east * Math.cos(angle) - north * Math.sin(angle))
  return side < 700 ? along : 0
}

function DigLabel({ metres, point }: { metres: number; point: Point }) {
  return (
    <MapMarker longitude={point[0]} latitude={point[1]} anchor="top" opacityWhenCovered="1">
      <MarkerContent className="tw-measure tw-below">
        <b>{metres} m</b> works to pipeline, as reported. Place given to about 1 km
      </MarkerContent>
    </MapMarker>
  )
}

function Tag({
  item,
  dot,
  selected,
  open,
  pinned,
  acknowledged,
  onHover,
  onPin,
  onOpen,
  onAcknowledge,
}: {
  item: Live
  dot: boolean
  selected: boolean
  open: boolean
  pinned: boolean
  acknowledged: boolean
  onHover: (id: string | null) => void
  onPin: (id: string) => void
  onOpen: () => void
  onAcknowledge: () => void
}) {
  const { condition, level, likelihood } = item
  return (
    <MapMarker longitude={condition.point[0]} latitude={condition.point[1]} anchor="bottom" opacityWhenCovered="1">
      <MarkerContent
        className="tw-anchor"
        style={{ color: levelColors[level], zIndex: open ? 5 : selected ? 4 : undefined }}
      >
        <div
          onPointerEnter={(event) => event.pointerType === 'mouse' && onHover(condition.id)}
          onPointerLeave={() => onHover(null)}
        >
          {open && !selected && (
            <div className="tw-reading tw-card">
              <header>
                <span>{condition.name}</span>
                <LevelBadge level={level} />
                <button
                  type="button"
                  aria-pressed={pinned}
                  aria-label={`${pinned ? 'Unpin' : 'Pin'} ${condition.name}`}
                  onClick={() => onPin(condition.id)}
                >
                  {pinned ? 'Pinned' : 'Pin'}
                </button>
              </header>
              <div className="tw-row">
                <strong>{formatReading(condition, item.value)}</strong>
                <Spark item={item} />
              </div>
              <p>
                {condition.readingOf}, {condition.place}
              </p>
              <footer>
                <span className="tw-prov">{condition.provenance}</span>
                <button type="button" onClick={onOpen}>
                  Fly to
                </button>
                <button type="button" disabled={acknowledged} onClick={onAcknowledge}>
                  {acknowledged ? 'Acknowledged' : 'Acknowledge'}
                </button>
              </footer>
            </div>
          )}
          <button
            type="button"
            className={`tw-tag ${dot ? 'is-dot' : ''} ${selected ? 'is-on' : ''}`}
            aria-label={`${condition.name}, ${levelWords[level].toLowerCase()}, ${condition.place}`}
            onClick={onOpen}
          >
            <span>
              <ConditionIcon kind={condition.kind} size={13} />
            </span>
            {!dot && (
              <b>
                {condition.name}
                <small>
                  {formatReading(condition, item.value)}, {Math.round(likelihood * 100)}%
                </small>
              </b>
            )}
          </button>
        </div>
        <i />
      </MarkerContent>
    </MapMarker>
  )
}
