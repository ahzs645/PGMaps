import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as maplibregl from 'maplibre-gl'
import { Compass, Layers, Minus, Pause, Play, Plus, RotateCcw, UtilityPole, Waves, X } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { MapControlGroup, MapControlItem } from '@/components/ui/map-control-button'
import { MapMenu } from '@/components/ui/map-essentials'
import { useMediaQuery } from '@/hooks/useMediaQuery'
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
  metresBetween,
  nearestOnLine,
  pointOnBearing,
  stationAlong,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { missionAt } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { crossingsOf, drawnRoute, exposureOf, frontOf, linesOf, runOf, type Crossing } from './exposure'
import {
  formatReading,
  hazardLine,
  levelColors,
  levelWords,
  lineOf,
  sourceAt,
  type Point,
  type TwinCondition,
} from './model'
import { reachTo, routeLength, stretchCode } from './lines'
import { digOf, parcelAbout, parcelColors, parcelKind, parcelName } from './land'
import { slopeGround } from './slope'
import { failsAt, failureWords } from './failure'
import { chanceText, ConditionIcon, LevelBadge, Spark, Drill } from './parts'
import { missionRunning, useTwin, type FireView, type Live } from './store'
import { GroundLayers } from './GroundLayers'
import { PeopleRings } from './PeopleRings'
import type { Vehicle } from './modelLayers'
import { ruler } from './pipeLayers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { satelliteRelief as styles } from './styles'
import { framedPose, runFlight, supportPose } from './flight'
import { TallTreeMarks } from './TallTreeMarks'
import { treesAt, TREES_FROM, type TallTree } from './tallTrees'

const TwinModels = lazy(() => import('./TwinModels'))
const parcelColor = ['get', 'color'] as const
const parcelOpacity = ['get', 'fill'] as const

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
/** How close the camera comes to each kind of condition. A dig 10 m from a pipe needs to be seen from nearby. */
const closeUps: Partial<Record<TwinCondition['kind'], number>> = {
  digging: 16.8,
  clearance: 15.6,
  erosion: 14.6,
  slope: 15.7,
  fire: 11.9,
}
/** Hours ahead the likelihood contours are drawn for. */
const SPREAD_HOURS = 24
/** Hours ahead the fire's edge is drawn for. */
const aheadHours = [1, 3, 6, 12, 24]
const spreadColors = ['#ff8a3d', '#ffb26b', '#ffdcb0']
const shareWords = (share: number) => `${Math.round(share * 100)}% of runs`
const compassWords = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const compass = (bearing: number) => compassWords[Math.round(((bearing % 360) + 360) / 45) % 8]

/** An arrow on the ground from one place to another, for the wind and the way a fire runs. */
const arrow =
  (points: readonly Point[], color: string, width: number): MapEffect =>
  ({ context, project }) => {
    const at = points.flatMap(([lng, lat]) => {
      const place = project(lng, lat)
      return place ? [place] : []
    })
    if (at.length < 2) return
    const [[bx, by], [ax, ay]] = [at[at.length - 1], at[at.length - 2]]
    const angle = Math.atan2(by - ay, bx - ax)
    const head = width * 4.5
    context.strokeStyle = context.fillStyle = color
    context.lineWidth = width
    context.lineJoin = context.lineCap = 'round'
    context.beginPath()
    at.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)))
    context.stroke()
    context.beginPath()
    context.moveTo(bx + Math.cos(angle) * head * 0.6, by + Math.sin(angle) * head * 0.6)
    for (const turn of [2.5, -2.5])
      context.lineTo(bx + Math.cos(angle + turn) * head, by + Math.sin(angle + turn) * head)
    context.fill()
  }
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
        const { x, y: foot } = map.project(condition.point)
        // A dig's tag stands on a longer stem than the others.
        const y = condition.kind === 'digging' ? foot - 52 : foot
        if (taken.some(([left, top]) => Math.abs(left - x) < 156 && Math.abs(top - y) < 52)) out.push(condition.id)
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

/** Whether the map is closer than a zoom, for marks that would crowd a wider view. */
function useCloserThan(map: MapRef | null, zoom: number) {
  const [closer, setCloser] = useState(false)
  useEffect(() => {
    if (!map) return
    const read = () => setCloser(map.getZoom() >= zoom)
    read()
    map.on('zoom', read)
    return () => {
      map.off('zoom', read)
    }
  }, [map, zoom])
  return closer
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
    pipe,
    stretch,
    fireView,
    setFireView,
    towerView,
    setEffects,
    items,
    missions,
    go,
    live,
    setTowerView,
    setTime,
  } = state
  const [map, setMap] = useState<MapRef | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [pins, setPins] = useState<string[]>([])
  const [layersOpen, setLayersOpen] = useState(false)
  const tools = useRef<HTMLDivElement>(null)
  // The menu closes on Escape, before anything under it does, and on a press anywhere else.
  useEffect(() => {
    if (!layersOpen) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setLayersOpen(false)
    }
    const press = (event: PointerEvent) => {
      if (!tools.current?.contains(event.target as Node)) setLayersOpen(false)
    }
    document.addEventListener('keydown', key, true)
    document.addEventListener('pointerdown', press, true)
    return () => {
      document.removeEventListener('keydown', key, true)
      document.removeEventListener('pointerdown', press, true)
    }
  }, [layersOpen])
  const [layers, setLayers] = useState<{
    lines: boolean
    models: boolean
    conditions: boolean
    reports: boolean
    contours: boolean
    crossings: boolean
    parcels: boolean
    /** The fire's final edge; null leaves it to the place. */
    edge: boolean | null
    /** Trees tall enough to reach a wire; null shows them where they are the subject. */
    tallTrees: boolean | null
  }>({
    lines: true,
    models: true,
    conditions: true,
    reports: false,
    contours: true,
    crossings: true,
    parcels: false,
    edge: null,
    tallTrees: null,
  })
  const orbit = useRef(true)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const animate = effects && !reduced

  const take = useCallback(
    (next: MapRef | null) => {
      setMap(next)
      onMap(next)
    },
    [onMap],
  )

  // Fly to what is chosen: the condition, the asset, or the whole site.
  const spot = Boolean(tower || pipe || stretch)
  // Back from a part of the line to all of it, the camera goes back too.
  const key = `${site.id}:${condition?.id ?? asset?.id ?? ''}:${simulating}:${asset && !condition ? !spot : !tower}`
  const [first, setFirst] = useState(true)
  const { left, right, top, bottom } = padding
  /** The view of what is chosen: the condition, the asset or the whole site. */
  const chosenView = () => {
    const small = map!.getContainer().clientWidth < 700
    // A line, or a part of one, is seen from end to end.
    const ends = stretch
      ? lineBetween(drawnRoute(stretch.line), stretch.from, stretch.to)
      : asset && !condition
        ? linesOf(site, asset.id).flatMap(drawnRoute)
        : site.aoi
    const whole = frameSite(map!, ends, site.bearing, padding)
    const near = condition && !stretch ? condition : null
    const zoom = near ? (closeUps[near.kind] ?? 12.4) : Math.min(16, whole.zoom)
    return {
      center: near?.point ?? whole.center,
      zoom: small && near ? zoom - 0.6 : zoom,
      pitch: near ? 58 : 50,
      bearing: site.bearing,
      padding: { left, right, top, bottom },
    }
  }
  const move = (view: ReturnType<typeof chosenView>, duration: number) => {
    if (first || window.matchMedia('(prefers-reduced-motion: reduce)').matches) map!.jumpTo(view)
    else map!.flyTo({ ...view, duration, curve: 1.25 })
    setFirst(false)
  }
  useEffect(() => {
    if (map && steer && !spot) move(chosenView(), 2200)
    // `key` stands for what is chosen; a panel opening moves the frame on its own below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, steer])
  useEffect(() => {
    if (map && steer && stretch) move(chosenView(), 1100)
    // As above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, steer, stretch])
  const pipePoint = useMemo(() => pipe && ruler(pipe.line).at(pipe.along), [pipe])
  useEffect(() => {
    if (!map || !steer || !pipePoint) return
    // Picked on the map, the place is in view already: keep the camera's own height.
    const zoom = Math.min(16.5, Math.max(14.3, map.getZoom()))
    const bearing = first ? site.bearing : map.getBearing()
    move({ center: pipePoint, zoom, pitch: 60, bearing, padding: { left, right, top, bottom } }, 1100)
    // As above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, steer, pipePoint])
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
      (index) => {
        // The tower may have been closed since the last frame.
        if (new URLSearchParams(window.location.search).has('tower')) go({ tower: `${lineId}:${index}`, quiet: true })
      },
      () => setTowerView((old) => ({ ...old, flight: null })),
    )
    // The flight leads the chosen tower on, so it does not start over when that changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, supports, flight, side])

  // A slow turn round the asset while simulating, until the viewer takes the camera.
  useEffect(() => {
    if (!map || !simulating || !animate || hidden) return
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
  }, [map, simulating, animate, hidden, key])

  const lives = useMemo(() => site.conditions.map((item) => live(item)), [site, live])
  const shown = useMemo(
    () =>
      lives.filter(({ condition: item }) =>
        simulating && condition ? item === condition : !filter || item.kind === filter,
      ),
    [lives, simulating, condition, filter],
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
  // One fire near two lines is one tag with a row for each line.
  const tags = useMemo(() => {
    const groups: Live[][] = []
    for (const item of shown) {
      const same = item.condition.hazard && groups.find(([one]) => one.condition.hazard === item.condition.hazard)
      if (same) same.push(item)
      else groups.push([item])
    }
    const weight = ({ condition: item, likelihood }: Live) =>
      Number(item.id === condition?.id) * 10 + likelihood * item.consequence
    return groups.map((group) => group.sort((a, b) => weight(b) - weight(a)))
  }, [shown, condition])
  const leads = useMemo(() => tags.map(([lead]) => lead), [tags])
  const overlapped = useTagRows(map, leads, condition?.id ?? null, names)

  const pipes = useMemo(
    () => lineData(site.lines.filter((line) => line.kind === 'pipe').map((line) => line.path)),
    [site],
  )
  const power = useMemo(
    () => lineData(site.lines.filter((line) => line.kind === 'power').map((line) => line.path)),
    [site],
  )
  /** The parts of lines that are chosen themselves, not for the place or the condition on them. */
  const held = useMemo(
    () =>
      stretch
        ? [{ line: stretch.line.id, from: stretch.from, to: stretch.to }]
        : asset && !condition && !pipe && !tower
          ? linesOf(site, asset.id).map((line) => ({ line: line.id, from: 0, to: routeLength(line) }))
          : [],
    [site, stretch, asset, condition, pipe, tower],
  )
  const chosen = useMemo(() => {
    if (stretch) return lineData([lineBetween(drawnRoute(stretch.line), stretch.from, stretch.to)])
    const id = condition?.asset ?? asset?.id
    return lineData(site.lines.filter((line) => line.asset === id && id).map((line) => line.path))
  }, [site, stretch, condition, asset])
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
  const later = useMemo(
    () =>
      site.fire && condition?.kind === 'fire'
        ? aheadHours.map((hours) => site.fire!.outlineAt(Math.max(0, fireHour) + hours, items))
        : [],
    [site, condition, fireHour, items],
  )
  const ahead = useMemo(() => lineData(fireView === 'hours' ? later : []), [later, fireView])
  const spread = useMemo(
    () =>
      site.fire && condition?.kind === 'fire' && fireView === 'chance'
        ? site.fire.spreadAt(fireHour, SPREAD_HOURS, items)
        : [],
    [site, condition, fireView, fireHour, items],
  )
  const spreadAreas = useMemo(() => spread.map(({ share, ring }) => ({ share, data: areaData([ring]) })), [spread])
  const run = useMemo(() => (fire && later.length ? runOf([fire.ring, ...later]) : []), [fire, later])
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
  const levels = lives.map(({ level }) => level).join()
  const exposures = useMemo(
    () => lives.flatMap(({ condition: item, level }) => exposureOf(site, item, level, fireHour, items)),
    // `lives` is new on every played frame; the stretches change with its levels and the half hour.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site, levels, fireHour, items],
  )
  const { checks, parcel, setParcel, twin } = state
  const tops = useMemo(() => Object.fromEntries(Object.entries(checks).map(([id, { top }]) => [id, top])), [checks])
  const dig = condition && digOf(twin.digs, condition)
  const showsParcels = page === 'control' && !tower && Boolean(layers.parcels || dig)
  const digs = useMemo(
    () => twin.digs.filter((item) => (dig ? item === dig : item.site === site.id)),
    [twin, dig, site],
  )
  const parcels = useMemo((): GeoJSON.FeatureCollection => {
    // Two digs can share a lot. Rights-of-way lie over the lots, so they come last.
    // Only lots a report could be about stand out, so nobody else's looks accused.
    const candidates = new Set(digs.flatMap((item) => item.parcels.filter(({ near }) => near).map(({ id }) => id)))
    const all = digs
      .flatMap((item) => item.parcels)
      .filter((item, i, list) => list.findIndex(({ id }) => id === item.id) === i)
    return {
      type: 'FeatureCollection',
      features: all
        .sort((a, b) => Number(parcelKind(a) === 'way') - Number(parcelKind(b) === 'way'))
        .map((item) => ({
          type: 'Feature',
          properties: {
            id: item.id,
            color:
              candidates.has(item.id) || parcelKind(item) !== 'private' ? parcelColors[parcelKind(item)] : '#5d6368',
            fill: parcelKind(item) === 'private' && candidates.has(item.id) ? 0.16 : 0.02,
            name: parcelName(item),
            about: parcelAbout[parcelKind(item)],
            pid: item.pid ?? '',
            ha: item.ha,
            out: !candidates.has(item.id),
          },
          geometry: { type: 'Polygon', coordinates: item.rings },
        })),
    }
  }, [digs])
  /** Lets what is chosen on a line out to another place on it. False when nothing on that line is chosen. */
  const reach = useCallback(
    (line: string, along: number) => {
      const at = pipe ? pipe.along : tower ? tower.supports.route[tower.index].metres : null
      const own = pipe?.line ?? tower?.line ?? stretch?.line
      if (own?.id !== line) return false
      const [from, to] = reachTo(at === null ? [stretch!.from, stretch!.to] : [at, at], along)
      go({ page: 'control', stretch: stretchCode(line, from, to) })
      return true
    },
    [pipe, tower, stretch, go],
  )
  const scene = useMemo(
    () => ({
      site,
      exposures,
      tower,
      pipe,
      held,
      gaps: towerView.gaps,
      tops,
      onTower: (line: string, index: number, extend?: boolean) => {
        setTowerView((old) => ({ ...old, flight: null }))
        const { metres } = site.lines.find(({ id }) => id === line)!.supports!.route[index]
        if (!extend || !reach(line, metres)) go({ page: 'control', tower: `${line}:${index}` })
      },
      onPipe: (line: string, along: number, extend?: boolean) => {
        if (!extend || !reach(line, along)) go({ page: 'control', pipe: `${line}:${(along / 1000).toFixed(2)}` })
      },
    }),
    [site, exposures, tower, pipe, held, towerView.gaps, tops, go, setTowerView, reach],
  )
  // Trees that could reach a wire, or stop close to one, and the one being looked at whatever it could do.
  const { tallTree, setTallTree, vegetationTab } = state
  const [hoveredTree, setHoveredTree] = useState<TallTree | null>(null)
  const scanned = useMemo(() => treesAt(site), [site])
  const pickedTree = scanned.find(({ id }) => id === tallTree) ?? null
  const treesMatter =
    (page === 'vegetation' && vegetationTab === 'canopy') || Boolean(tower?.supports.tallTrees?.(tower.index))
  const showsTrees = scanned.length > 0 && (layers.tallTrees ?? treesMatter)
  const markedTrees = useMemo(
    () => (showsTrees ? scanned.filter((tree) => tree.reach !== 'clear' || tree === pickedTree) : []),
    [showsTrees, scanned, pickedTree],
  )
  const pickTree = useCallback(
    (tree: TallTree) => {
      setTallTree(tree.id)
      if (tower && tower.index !== tree.span) go({ tower: `${tower.line.id}:${tree.span}`, quiet: true })
    },
    [setTallTree, tower, go],
  )
  useEffect(() => {
    if (!map || !steer || !pickedTree) return
    const { x, y } = map.project(pickedTree.point)
    const { clientWidth, clientHeight } = map.getContainer()
    const inView = x > left + 40 && x < clientWidth - right - 40 && y > top + 60 && y < clientHeight - bottom - 60
    if (inView && map.getZoom() > 16) return
    move(
      {
        center: pickedTree.point,
        zoom: Math.max(17, map.getZoom()),
        pitch: 60,
        bearing: map.getBearing(),
        padding: { left, right, top, bottom },
      },
      1100,
    )
    // Only when another tree is picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, steer, pickedTree])
  const treesStand = useCloserThan(map, TREES_FROM) && layers.models && layers.lines
  const drawn = useMemo(
    () => ({
      ...scene,
      tallTrees: markedTrees.length
        ? { trees: markedTrees, picked: tallTree, onPick: pickTree, onHover: setHoveredTree }
        : null,
    }),
    [scene, markedTrees, tallTree, pickTree],
  )
  const closer = useCloserThan(map, 12.2)
  const crossings = useMemo(() => crossingsOf(site), [site])
  const vehicles = useMemo(
    (): Vehicle[] => [
      ...missions
        .filter((item) => item.site === site.id && missionRunning(item))
        .flatMap((mission): Vehicle[] => {
          const { position, bearing } = missionAt(mission.phases, mission.elapsed!)
          return position
            ? [
                {
                  kind: mission.kind === 'drone' ? 'drone' : 'pickup',
                  id: mission.id,
                  point: position as Point,
                  bearing: bearing ?? 0,
                },
              ]
            : []
        }),
      ...site.conditions
        .filter((item) => item.kind === 'digging')
        .map((item): Vehicle => {
          const pipe = nearestOnLine(item.point, lineOf(site, item.asset)!.path)
          return { kind: 'excavator', id: item.id, point: item.point, bearing: bearingTo(item.point, pipe.point) }
        }),
    ],
    [missions, site],
  )
  const near =
    condition?.kind === 'fire' && fire && fire.ring.length > 3 ? frontOf(site, condition.asset, fire.ring) : null
  const front = near && near.distance > 0 ? near : null
  // What the panel says is what the map says: the condition's own distance, not a second measurement.
  const frontKm = condition?.unit === 'km' ? valueAt(live(condition).series, time) : (front?.distance ?? 0) / 1000

  // How far along the line of approach the fire is at each hour, dropping hours too close to read apart.
  const aheadLabels: { hours: number; point: Point }[] = []
  if (front && later.length && fireView === 'hours') {
    const heading = bearingTo(front.point, front.onto)
    let last = 0
    for (const [i, ring] of later.entries()) {
      const hours = aheadHours[i]
      const reach = Math.max(...ring.map((point) => reachAlong(front.point, point, heading)))
      if (reach < last + 380 || reach > front.distance - 300) continue
      last = reach
      aheadLabels.push({ hours, point: pointOnBearing(front.point, heading, reach) as Point })
    }
  }

  // The wind blows over the fire from its upwind side, as long as the fire is wide.
  const windArrow = useMemo(() => {
    if (condition?.kind !== 'fire' || !fire || fire.ring.length < 4) return null
    if (!front) return null
    // Beside the front, where the map is looking, on the side away from the way it runs.
    const gap = Math.min(2600, Math.max(700, front.distance))
    const [side] = [90, -90]
      .map((turn) => pointOnBearing(front.point, windTo + turn, gap * 0.75))
      .sort((a, b) => metresBetween(b, front.onto) - metresBetween(a, front.onto))
    return [pointOnBearing(side, windTo + 180, gap * 0.35), pointOnBearing(side, windTo, gap * 0.35)] as Point[]
  }, [condition, fire, front, windTo])

  // The ground a slope reading is about, whatever its level.
  const slope = useMemo(() => (condition && !spot ? slopeGround(site, condition) : null), [site, condition, spot])
  const slopeColor = levelColors[condition ? live(condition).level : 'low']
  const fails = slope && condition ? failsAt(condition, live(condition).series) : null
  const slides = fails === null ? '' : failureWords(site, fails, time)
  const slopeArea = useMemo(() => areaData(slope ? [slope.ring] : []), [slope])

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
      if (item.kind === 'digging' || item.kind === 'rupture')
        list.push(lightBeam(item.point, color, item.id === condition?.id ? 150 : 84))
      list.push(pulseAt(item.point, color))
    }
    // The models carry the colour themselves; without them the stretch is drawn on the ground.
    if (!layers.models)
      for (const { line, from, to, level } of exposures)
        list.push(
          glowingLine(lineBetween(drawnRoute(site.lines.find(({ id }) => id === line)!), from, to), levelColors[level]),
        )
    for (const path of slope?.arrows ?? []) list.push(arrow(path, slopeColor, 2.4))
    if (front) list.push(marchingLine([front.point, front.onto], { dash: [2, 5], speed: 16 }))
    if (run.length && fireView !== 'off') list.push(arrow(run, '#ff9a5c', 2.6))
    if (windArrow) list.push(arrow(windArrow, '#bfe3ff', 2.2))
    if (condition?.kind === 'digging')
      list.push(
        marchingLine([condition.point, nearestOnLine(condition.point, lineOf(site, condition.asset)!.path).point]),
      )
    const ringed = simulating && !slope
    if (ringed) {
      const middle = (condition ?? asset ?? { point: site.center }).point
      const radius = asset?.ring ?? twinRing(condition?.kind)
      list.push(rangeRing(middle, radius, { label: ringLabel }))
    }
    if (condition?.kind === 'rupture')
      // `PeopleRings` labels it on the control page.
      list.push(
        rangeRing(condition.point, 2000, {
          label: page === 'control' ? undefined : ringLabel,
          arcs: false,
          color: levelColors.high,
        }),
      )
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
  }, [
    page,
    windTo,
    wind,
    rain,
    fire,
    time,
    site,
    condition,
    asset,
    simulating,
    lives,
    missions,
    tower,
    layers.models,
    exposures,
    run,
    fireView,
    slope,
    slopeColor,
  ])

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
      >
        <MapMenu />
        <MapSpotlight ring={site.aoi} />
        {(page === 'ground' || layers.contours) && <GroundLayers classes={page === 'ground'} />}
        {showsParcels && (
          <MapFillLayer
            data={parcels}
            sourceKey="parcels"
            fillColor={parcelColor}
            fillOpacity={parcelOpacity}
            lineColor={parcelColor}
            lineWidth={1.1}
            lineOpacity={0.75}
            selectedId={parcel}
            onFeatureClick={dig ? (id) => setParcel(Number(id) === parcel ? null : Number(id)) : undefined}
            hoverFillOpacity={0.24}
            hoverHtml={({ name, about, pid, ha, out }) =>
              mapTooltipHtml({
                title: String(name),
                subtitle: String(about),
                rows: [
                  ['PID', String(pid)],
                  ['Area', `${ha} ha`],
                ],
                lines: out ? ['Not one of the lots the report could be about'] : [],
              })
            }
          />
        )}
        {slope && (
          // A new layer for a new level: draped on the ground, a changed colour is not always drawn again.
          <MapFillLayer
            key={slopeColor}
            data={slopeArea}
            sourceKey="slope"
            fillColor={slopeColor}
            fillOpacity={0.2}
            lineColor={slopeColor}
            lineWidth={2}
            lineOpacity={0.95}
            interactive={false}
          />
        )}
        <PeopleRings />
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
            {spreadAreas.map(({ share, data }, i) => (
              <MapFillLayer
                key={share}
                data={data}
                sourceKey={`fire-spread-${i}`}
                fillColor={spreadColors[i]}
                fillOpacity={0.13}
                lineColor={spreadColors[i]}
                lineWidth={1.5}
                lineOpacity={0.9}
                interactive={false}
              />
            ))}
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
              opacity={layers.models ? 0.22 : 0.95}
              interactive={false}
            />
            <MapLineLayer
              data={pipes}
              sourceKey="pipes"
              color="#f7a8c4"
              width={6}
              blur={5}
              opacity={layers.models ? 0.2 : 0.35}
              interactive={false}
            />
            <MapLineLayer
              data={pipes}
              sourceKey="pipes"
              color="#ffc4d8"
              width={layers.models ? 1.2 : 2}
              opacity={layers.models ? 0.5 : 0.95}
              dashArray={layers.models ? [3, 3] : undefined}
              interactive={false}
            />
            <MapLineLayer
              data={chosen}
              sourceKey="chosen"
              color="#ffffff"
              width={layers.models ? 2 : 3}
              opacity={layers.models ? 0.3 : 0.95}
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
            <TwinModels
              scene={drawn}
              vehicles={vehicles}
              trees={towerView.trees}
              flying={flight === 'spans'}
              hidden={hidden}
              animate={animate}
            />
          </Suspense>
        )}
        {markedTrees.length > 0 && (
          <TallTreeMarks
            trees={markedTrees}
            picked={pickedTree}
            hovered={hoveredTree}
            taken={site.lines.find(({ supports }) => supports?.tallTrees)!.supports!.profile?.(0)?.taken ?? ''}
            standing={treesStand}
            onPick={pickTree}
          />
        )}
        {!hidden && <MapEffects effects={drawings} paused={!effects} />}
        {showsTags &&
          tags.map((group) => {
            const id = group[0].condition.id
            const selected = group.some((item) => item.condition.id === condition?.id)
            return (
              <Tag
                key={group[0].condition.hazard ?? id}
                group={group}
                dot={overlapped.includes(id) && !selected}
                selected={selected}
                current={condition?.id ?? null}
                open={hovered === id || pins.includes(id)}
                pinned={pins.includes(id)}
                onHover={setHovered}
                onPin={(id) => setPins((old) => (old.includes(id) ? old.filter((pin) => pin !== id) : [...old, id]))}
                onOpen={(id) => go({ condition: id, asset: null })}
                onAcknowledge={() => group.forEach((item) => state.decide(item.condition.id, 'acknowledged'))}
                acknowledged={group.every((item) => state.decisionOf(item.condition.id) !== 'open')}
              />
            )
          })}
        {layers.crossings &&
          layers.lines &&
          !tower &&
          page === 'control' &&
          (closer || pipe) &&
          crossings.map((item) => (
            <CrossingMark
              key={item.id}
              item={item}
              on={pipe?.line.id === item.line && Math.abs(pipe.along - item.along) < 60}
              onPick={() => scene.onPipe(item.line, item.along)}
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
              <b>{frontKm.toFixed(1)} km</b> <span>front to the line</span>
            </MarkerContent>
          </MapMarker>
        )}
        {aheadLabels.map(({ hours, point }) => (
          <MapMarker key={hours} longitude={point[0]} latitude={point[1]} anchor="bottom" opacityWhenCovered="1">
            <MarkerContent className="tw-ahead">
              <button
                type="button"
                title="Move the clock to this hour"
                onClick={() => setTime(Math.max(0, fireHour) + hours)}
              >
                +{hours} h
              </button>
            </MarkerContent>
          </MapMarker>
        ))}
        {!tower && fireView !== 'off' && run.length > 0 && (
          <Note point={run[run.length - 1]}>
            Runs {compass(bearingTo(run[0], run[run.length - 1]))},{' '}
            {(metresBetween(run[0], run[run.length - 1]) / 1000).toFixed(1)} km in {aheadHours[aheadHours.length - 1]} h
          </Note>
        )}
        {!tower && windArrow && (
          <Note point={windArrow[0]}>
            Wind from {compass(windTo + 180)}, {wind.toFixed(0)} km/h
          </Note>
        )}
        {spread.map(({ share, ring }) => (
          <Note key={share} point={ring.reduce((a, b) => (b[1] < a[1] ? b : a))}>
            {shareWords(share)}
          </Note>
        ))}
        {slope && (
          <MapMarker longitude={slope.top[0]} latitude={slope.top[1]} anchor="bottom" opacityWhenCovered="1">
            <MarkerContent className="tw-measure">
              <b>The slope in question</b>, {Math.round(slope.steepness)}° at the pipe. It falls{' '}
              {Math.round(slope.fall)} m{slides && <em className="tw-slides">{slides}</em>}
            </MarkerContent>
          </MapMarker>
        )}
        {stretch && (
          <Note point={stationAlong(drawnRoute(stretch.line), (stretch.from + stretch.to) / 2).point as Point}>
            <b>{stretch.line.name}</b>, km {(stretch.from / 1000).toFixed(1)} to {(stretch.to / 1000).toFixed(1)}
          </Note>
        )}
        {pipe && pipePoint && (
          <MapMarker
            longitude={pipePoint[0]}
            latitude={pipePoint[1]}
            anchor="top"
            offset={[0, 12]}
            opacityWhenCovered="1"
          >
            <MarkerContent className="tw-measure">
              <b>{pipe.line.name}</b> km {(pipe.along / 1000).toFixed(1)}
            </MarkerContent>
          </MapMarker>
        )}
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
      <div className="tw-tools" role="group" ref={tools} aria-label="Map tools">
        <MapControlGroup>
          <MapControlItem label="Zoom in" onClick={() => zoomBy(1)}>
            <Plus className="size-4" />
          </MapControlItem>
          <MapControlItem label="Zoom out" onClick={() => zoomBy(-1)}>
            <Minus className="size-4" />
          </MapControlItem>
          <MapControlItem label="Face north" onClick={() => map?.easeTo({ bearing: 0, duration: 500 })}>
            <Compass className="size-4" />
          </MapControlItem>
        </MapControlGroup>
        <MapControlGroup>
          <MapControlItem
            label="Reset view"
            onClick={() => {
              if (!map) return
              map.flyTo({ ...chosenView(), duration: 900 })
            }}
          >
            <RotateCcw className="size-4" />
          </MapControlItem>
          <MapControlItem
            label={effects ? 'Pause animation' : 'Play animation'}
            pressed={!effects}
            onClick={() => setEffects(!effects)}
          >
            {effects ? <Pause className="size-4" /> : <Play className="size-4" />}
          </MapControlItem>
          <MapControlItem label="Layers" expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}>
            <Layers className="size-4" />
          </MapControlItem>
        </MapControlGroup>
        {layersOpen && (
          <div className="tw-layers tw-card">
            {(
              [
                ['lines', 'Pipelines and power lines'],
                ['models', '3D models'],
                ['conditions', 'Condition tags'],
                ['crossings', 'Crossings, once closer in'],
                ...(twin.digs.some((item) => item.site === site.id)
                  ? ([['parcels', 'Land parcels near the digs']] as const)
                  : []),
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
            {scanned.some(({ reach }) => reach !== 'clear') && (
              <label>
                <input
                  type="checkbox"
                  checked={showsTrees}
                  onChange={() => setLayers((old) => ({ ...old, tallTrees: !showsTrees }))}
                />
                Trees tall enough to reach a wire
              </label>
            )}
            {site.fire && (
              <div>
                Fire outlook
                <FireOutlook value={fireView} onChange={setFireView} />
              </div>
            )}
            {layers.models && (
              <p>
                Models are drawn larger than life until you zoom in. The real pipes are buried: the stands are there to
                show their route, dashed on the ground.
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
        <b>{metres} m</b> works to the pipe, as reported. The place is known to about 1 km
      </MarkerContent>
    </MapMarker>
  )
}

/** How the fire's next day is drawn. */
export function FireOutlook({ value, onChange }: { value: FireView; onChange: (value: FireView) => void }) {
  return (
    <SegmentedControl<FireView>
      label="Fire outlook"
      value={value}
      options={[
        { value: 'hours', label: 'By hour' },
        { value: 'chance', label: 'By likelihood' },
        { value: 'off', label: 'Off' },
      ]}
      onChange={onChange}
    />
  )
}

const Note = ({ point, children }: { point: Point; children: ReactNode }) => (
  <MapMarker longitude={point[0]} latitude={point[1]} anchor="top" offset={[0, 8]} opacityWhenCovered="1">
    <MarkerContent className="tw-measure">{children}</MarkerContent>
  </MapMarker>
)

const crossingIcons = { river: Waves, power: UtilityPole, pipe: X }
function CrossingMark({ item, on, onPick }: { item: Crossing; on: boolean; onPick: () => void }) {
  const Icon = crossingIcons[item.kind]
  const words = `${item.kind === 'power' ? 'Passes under' : 'Crosses'} ${item.other}, km ${(item.along / 1000).toFixed(1)}`
  return (
    <MapMarker longitude={item.point[0]} latitude={item.point[1]} anchor="center" opacityWhenCovered="0.3">
      <MarkerContent className="tw-crossing">
        <button type="button" data-kind={item.kind} aria-pressed={on} aria-label={words} title={words} onClick={onPick}>
          <Icon size={11} strokeWidth={2.2} />
        </button>
      </MarkerContent>
    </MapMarker>
  )
}

function Tag({
  group,
  dot,
  selected,
  current,
  open,
  pinned,
  acknowledged,
  onHover,
  onPin,
  onOpen,
  onAcknowledge,
}: {
  /** The conditions one hazard makes, the one to show first. */
  group: Live[]
  dot: boolean
  selected: boolean
  current: string | null
  open: boolean
  pinned: boolean
  acknowledged: boolean
  onHover: (id: string | null) => void
  onPin: (id: string) => void
  onOpen: (id: string) => void
  onAcknowledge: () => void
}) {
  const { condition, level, value } = group[0]
  const { time } = useTwin()
  const name = condition.hazard ?? condition.name
  return (
    <MapMarker longitude={condition.point[0]} latitude={condition.point[1]} anchor="bottom" opacityWhenCovered="1">
      <MarkerContent
        className={`tw-anchor is-${condition.kind}`}
        style={{ color: cssPictureColour(levelColors[level]), zIndex: open ? 5 : selected ? 4 : dot ? undefined : 2 }}
      >
        <div
          onPointerEnter={(event) => event.pointerType === 'mouse' && onHover(condition.id)}
          onPointerLeave={() => onHover(null)}
        >
          {open && !selected && (
            <div className="tw-reading tw-card">
              <header>
                <span>{name}</span>
                <LevelBadge level={level} />
                <button
                  type="button"
                  aria-pressed={pinned}
                  aria-label={`${pinned ? 'Unpin' : 'Pin'} ${name}`}
                  onClick={() => onPin(condition.id)}
                >
                  {pinned ? 'Pinned' : 'Pin'}
                </button>
              </header>
              <div className="tw-row">
                <strong>{formatReading(condition, value)}</strong>
                <Spark item={group[0]} />
              </div>
              <p>
                {condition.readingOf}, {condition.place}
              </p>
              <footer>
                <span className="tw-prov">{sourceAt(condition, time)}</span>
                <button type="button" onClick={() => onOpen(condition.id)}>
                  Fly to
                </button>
                <button type="button" disabled={acknowledged} onClick={onAcknowledge}>
                  {acknowledged ? 'Acknowledged' : 'Acknowledge'}
                </button>
              </footer>
            </div>
          )}
          <div className={`tw-tag ${dot ? 'is-dot' : ''} ${selected ? 'is-on' : ''}`}>
            <button
              type="button"
              aria-label={`${name}, ${levelWords[level].toLowerCase()}, ${condition.place}`}
              onClick={() => onOpen(condition.id)}
            >
              <span>
                <ConditionIcon kind={condition.kind} size={13} />
              </span>
              {!dot && (
                <b>
                  {name} <Drill condition={condition} />
                  {group.length === 1 && (
                    <small>
                      {formatReading(condition, value)}, {chanceText(group[0]).toLowerCase()}
                    </small>
                  )}
                </b>
              )}
            </button>
            {!dot && group.length > 1 && (
              <ul>
                {group.map((item) => (
                  <li key={item.condition.id}>
                    <button
                      type="button"
                      aria-pressed={item.condition.id === current}
                      title={`${item.condition.name}: ${formatReading(item.condition, item.value)} ${item.condition.readingOf}`}
                      onClick={() => onOpen(item.condition.id)}
                    >
                      <i style={{ background: levelColors[item.level] }} />
                      {hazardLine(item.condition)}
                      <small>
                        {formatReading(item.condition, item.value)}, {chanceText(item).toLowerCase()}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <i />
      </MarkerContent>
    </MapMarker>
  )
}
