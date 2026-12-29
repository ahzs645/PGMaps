import type { Map as MapGL } from 'maplibre-gl'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import type { readFacilityFloors } from '../visitorFloors'
import { fitCampus, original } from '../alignment'
import type { Campus, Floor } from '../campus'
import type { FacilityLevel } from '../facilityRoutes'
import { campusFlight } from '../campusFlight'
import type { StatPoint } from '../campusStatsTypes'
import { pointOnFloor, type RoomTint } from '../campusStatsView'
import { FitButton, FitSlot } from '../FitButton'
import { drawOverlay, labelFades, surface } from '../floorOverlay'
import {
  facilityFloorScene,
  mainFloorScene,
  storeyElevation,
  storeyName,
  venueFrame,
  venueOf,
  type DoorDisplay,
  type FloorScene,
  type Frame,
  type Storey,
} from '../mapFloors'
import { drawingAppearance } from '../presentation'
import { mapScale, type LabelRank, type RoomLabel } from '../roomLabels'
import { floorAtom, interiorAtom } from '../state/web'
import type { XY } from '../walking'
import { middleOf, type LiveBuilding } from './buildings'
import { heatFill, type HeatRamp, type HeatSample } from './heat'
import { frameLive, zoomFor, type LiveView } from './liveCamera'
import { liveFloors } from './liveFloors'
import { liveHit, paintLive, type LiveHits, type LivePicture } from './livePaint'
import { plainRooms, roomFill } from './roomFill'

type Drawing = Parameters<typeof mainFloorScene>[1]
type Interiors = ReturnType<typeof readFacilityFloors>
const later = notAsked<Drawing, Error>('indoor-maps:live-floor-idle')
const doors: DoorDisplay = { showRooms: true, framePassages: true }
const WASH = 'unbc-live-wash'
const interiors = notAsked<Interiors, Error>('indoor-maps:live-interiors-idle')

/** What a press on the live map was on. A room comes with the point pressed. */
export type LivePress = { mark: string } | { door: string } | { floor: Storey } | { room?: string; point: StatPoint }

export interface LookAt {
  storey: string
  points: readonly (readonly number[])[]
  /** Each request is a new number, so asking twice goes there twice. */
  id: number
}

/** Readings blended over whole floors, in place of rooms in one colour each. */
export interface LiveHeat {
  ramp: HeatRamp
  samples: ReadonlyMap<string, readonly HeatSample[]>
}

export interface LiveMapProps {
  campus: Campus
  building: LiveBuilding
  floor: Storey
  view: LiveView
  dark: boolean
  labels: boolean
  named?: ReadonlyMap<string, RoomLabel>
  tint?: RoomTint
  heat?: LiveHeat
  picture: LivePicture
  /** Asked for on every frame while `running`: who is where now. */
  moving?: () => LivePicture
  running: boolean
  look?: LookAt
  onPress: (press: LivePress) => void
  /** A press goes through the marks to the floor under them. */
  placing?: boolean
  onFloors?: (problem: string | undefined, loading: boolean) => void
  children?: ReactNode
}

/** One building on its own, one floor at a time or all of them apart, with what the page puts on it. */
export function LiveMap({ children, ...props }: LiveMapProps) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [fit] = useState(() => fitCampus(original))
  const { building } = props
  const frame = useMemo(() => venueFrame(building.venue, fit), [building, fit])
  return (
    <FitSlot value={slot}>
      <Map
        center={frame.at(...middleOf(building))}
        zoom={16}
        minZoom={14}
        maxZoom={21}
        maxPitch={80}
        canvasContextAttributes={{ antialias: true }}
        controls={
          <MapControls position="bottom-right" showCompass draggableCompass>
            <div ref={setSlot} className="contents" />
          </MapControls>
        }
      >
        <Floors key={building.id} {...props} frame={frame} />
        {children}
      </Map>
    </FitSlot>
  )
}

type Plan = [campus: Campus, frame: Frame, dark: boolean]
function useScene(storey: Storey | undefined, wanted: boolean, ...[campus, frame, dark]: Plan) {
  const main = !!storey && venueOf(storey) === 'main'
  const own = useRead(wanted && main ? floorAtom(storey as Floor) : later)
  const others = useRead(wanted && storey && !main ? interiorAtom : interiors)
  const plan = main ? undefined : others.data?.buildings.flatMap((b) => b.floors).find(({ id }) => id === storey)
  const drawing = own.data
  const scene = useMemo(() => {
    if (!storey) return undefined
    if (plan) return plainRooms(facilityFloorScene(storey as FacilityLevel, plan, frame, dark, doors), dark)
    return drawing && main
      ? plainRooms(mainFloorScene(storey as Floor, drawing, campus.directory, frame, dark, doors), dark)
      : undefined
  }, [storey, main, plan, drawing, campus, frame, dark])
  return { floor: storey, scene, error: main ? own.error : others.error }
}
/** All the floors' drawings: the one on show first, and the others as soon as it is here. */
function useScenes(floors: readonly Storey[], chosen: Storey, ...plan: Plan) {
  const [rest, setRest] = useState(false)
  const wants = (floor: Storey | undefined) => rest || floor === chosen
  // No building has more than five.
  const all = [
    useScene(floors[0], wants(floors[0]), ...plan),
    useScene(floors[1], wants(floors[1]), ...plan),
    useScene(floors[2], wants(floors[2]), ...plan),
    useScene(floors[3], wants(floors[3]), ...plan),
    useScene(floors[4], wants(floors[4]), ...plan),
  ]
  const { scene, error } = all.find(({ floor }) => floor === chosen)!
  if (scene && !rest) setRest(true)
  return { scenes: all.map((one) => one.scene), error, loading: !scene }
}

function Floors({
  campus,
  building,
  floor,
  view,
  dark,
  labels,
  named,
  tint,
  heat,
  picture,
  moving,
  running,
  look,
  onPress,
  placing,
  onFloors,
  frame,
}: Omit<LiveMapProps, 'children'> & { frame: Frame }) {
  const { map, isLoaded } = useMap()
  const { scenes, error, loading } = useScenes(building.floors, floor, campus, frame, dark)
  const [layer] = useState(() => liveFloors('unbc-live-floors', building))
  const [names] = useState(() => new globalThis.Map(building.floors.map((f) => [f as string, storeyName(f)])))
  const [flight] = useState(() => campusFlight())
  const [fades] = useState(labelFades)
  const hits = useRef<LiveHits>([])
  const repaint = useRef<() => void>(() => {})
  const apart = view === 'stacked'
  const report = useEffectEvent(() => onFloors?.(error ?? undefined, loading))
  useEffect(() => report(), [error, loading])

  useEffect(() => {
    if (!map || !isLoaded) return
    const add = () => {
      if (!map.getLayer(WASH))
        map.addLayer({
          id: WASH,
          type: 'background',
          paint: { 'background-opacity': 0, 'background-opacity-transition': { duration: 500, delay: 0 } },
        })
      if (!map.getLayer(layer.id)) map.addLayer(layer)
    }
    add()
    // A new style for light or dark takes every layer with it.
    map.on('styledata', add)
    return () => {
      map.off('styledata', add)
      if (map.getLayer(layer.id)) map.removeLayer(layer.id)
      if (map.getLayer(WASH)) map.removeLayer(WASH)
    }
  }, [map, isLoaded, layer])
  useEffect(() => {
    for (const scene of scenes) if (scene) layer.setScene(scene)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list every time, of the same scenes
  }, [layer, ...scenes])
  useEffect(() => {
    for (const scene of scenes) {
      if (!scene) continue
      const samples = heat?.samples.get(scene.storey)
      const colours = tint?.get(scene.storey)
      layer.setFill(
        scene.storey,
        samples ? heatFill(scene, samples, heat!.ramp, dark) : colours?.size ? roomFill(scene, colours) : undefined,
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new list every time, of the same scenes
  }, [layer, tint, heat, dark, ...scenes])
  useEffect(() => {
    layer.show(floor, apart, window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [layer, floor, apart])
  useEffect(() => {
    if (!map || !isLoaded) return
    const wash = () => {
      if (!map.getLayer(WASH)) return
      map.setPaintProperty(WASH, 'background-color', drawingAppearance(dark).surface)
      map.setPaintProperty(WASH, 'background-opacity', apart ? 1 : 0)
    }
    wash()
    map.once('idle', wash)
    return () => {
      map.off('idle', wash)
    }
  }, [map, isLoaded, apart, dark])

  // The camera

  const whole = (duration: number) => {
    if (!map) return
    flight.start(
      map,
      () => {
        const { clientWidth, clientHeight } = map.getContainer()
        const { pitch, bearing, metres } = frameLive(building, view, clientWidth, clientHeight)
        const center = frame.at(...middleOf(building))
        return { center, pitch, bearing, zoom: zoomFor(metres, center[1]) }
      },
      view === 'flat',
      duration,
    )
  }
  const enter = useEffectEvent(whole)
  const shown = useRef<LiveView | undefined>(undefined)
  useEffect(() => {
    if (!map || !isLoaded) return
    enter(shown.current ? 700 : 0)
    shown.current = view
  }, [map, isLoaded, view])
  const visit = useEffectEvent(({ points }: LookAt) => {
    // The whole stack is on the screen already.
    if (!map || apart || !points.length) return
    flight.start(
      map,
      () => {
        const [xs, zs] = [0, 1].map((axis) => points.map((p) => p[axis]))
        const middle = [xs, zs].map((v) => (Math.min(...v) + Math.max(...v)) / 2) as XY
        const across = Math.max(...xs) - Math.min(...xs) + Math.max(...zs) - Math.min(...zs)
        const { clientWidth, clientHeight } = map.getContainer()
        const metres = Math.max(0.09, (across * 1.15 + 24) / Math.max(160, Math.min(clientWidth, clientHeight)))
        const center = frame.at(...middle)
        return { center, zoom: zoomFor(metres, center[1]) }
      },
      view === 'flat',
      700,
    )
  })
  useEffect(() => {
    if (look && map && isLoaded) visit(look)
  }, [look, map, isLoaded])
  useEffect(() => {
    if (!map) return
    const ended = (event: object) => flight.ended(event)
    const resized = () => flight.again(map)
    map.on('moveend', ended)
    map.on('resize', resized)
    return () => {
      map.off('moveend', ended)
      map.off('resize', resized)
    }
  }, [map, flight])

  // Names under what moves, on canvases of their own: only the moving one is drawn again between map frames.

  const project = (id: string, at: readonly number[]) => {
    const { clientWidth, clientHeight } = map!.getCanvas()
    return layer.project(id as Storey, at, clientWidth, clientHeight)
  }
  const quiet = useMemo(() => new Set<LabelRank>(view === 'flat' ? ['number', 'detail'] : []), [view])
  const drawNames = useEffectEvent((context: CanvasRenderingContext2D, width: number, height: number) => {
    const scale = mapScale(map!.getZoom(), map!.getCenter().lat)
    const states = apart
      ? []
      : layer.visible().map(({ floor: id, scene }) => ({
          scene,
          layer: { project: (at: readonly number[]) => project(id, at), room: () => undefined },
          scale,
          dark,
          labels,
          named,
          without: quiet,
        }))
    if (drawOverlay(context, width, height, states, fades).fading) map!.triggerRepaint()
  })
  const drawLive = useEffectEvent((context: CanvasRenderingContext2D, width: number, height: number) => {
    const pictures = moving ? [picture, moving()] : [picture]
    hits.current = paintLive(
      context,
      {
        floors: layer.visible(),
        project,
        heightAt,
        scale: mapScale(map!.getZoom(), map!.getCenter().lat),
        dark,
        apart,
        names,
        corners: building.x.flatMap((x) => building.z.map((z): XY => [x, z])),
        width,
        height,
      },
      pictures,
    )
  })
  useEffect(() => {
    if (!map || !isLoaded) return
    const under = map.getCanvas()
    const [low, high] = ['names', 'marks'].map((name) => {
      const canvas = document.createElement('canvas')
      canvas.setAttribute('aria-hidden', 'true')
      canvas.className = 'pointer-events-none absolute inset-0 size-full'
      canvas.dataset.testid = 'live-' + name
      return canvas
    })
    under.after(low, high)
    const draw = (canvas: HTMLCanvasElement, paint: typeof drawLive) => {
      const { clientWidth: width, clientHeight: height } = under
      if (canvas.width !== under.width || canvas.height !== under.height) {
        canvas.width = under.width
        canvas.height = under.height
      }
      const context = canvas.getContext('2d')
      if (!context || !width) return
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
      paint(context, width, height)
    }
    const live = () => draw(high, (...args) => drawLive(...args))
    const all = () => {
      draw(low, (...args) => drawNames(...args))
      live()
    }
    repaint.current = live
    map.on('render', all)
    map.triggerRepaint()
    return () => {
      map.off('render', all)
      repaint.current = () => {}
      low.remove()
      high.remove()
    }
  }, [map, isLoaded])
  useEffect(() => {
    map?.triggerRepaint()
  }, [map, picture, labels, named, moving, quiet])
  useEffect(() => {
    if (!running) return
    let frame = 0
    const step = () => {
      repaint.current()
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [running])

  const hitAt = useEffectEvent((point: { x: number; y: number }) =>
    liveHit(placing ? hits.current.filter(({ hit }) => 'floor' in hit) : hits.current, point),
  )
  const press = useEffectEvent((point: { x: number; y: number }) => {
    const hit = hitAt(point)
    if (hit) return onPress('floor' in hit ? { floor: hit.floor as Storey } : hit)
    const found = map && placeAt(map, layer.visible(), point)
    if (found) onPress(found)
  })
  const hover = useEffectEvent((point: { x: number; y: number }) => {
    map!.getCanvas().style.cursor = hitAt(point) ? 'pointer' : placing ? 'crosshair' : ''
  })
  /** The highest floor under a point that has something there. */
  function placeAt(map: MapGL, floors: { floor: Storey; scene: FloorScene }[], point: { x: number; y: number }) {
    const { lng, lat } = map.unproject([point.x, point.y])
    for (const { floor: id, scene } of floors.reverse()) {
      const room = layer.room(id, point.x, point.y)
      const at = pointOnFloor(scene.frame, storeyElevation(id) + 0.05, (p) => project(id, p), point, [lng, lat])
      if (!at) continue
      const [x, y] = scene.frame.put(...at, 0)
      const near = scene.labels.some((l) => Math.hypot(l.at[0] - x, l.at[1] - y) < 14 * scene.frame.metre)
      if (room || near) return { room, point: { storey: id, at } }
    }
  }
  useEffect(() => {
    if (!map || !isLoaded) return
    const click = (event: { point: { x: number; y: number } }) => press(event.point)
    const move = (event: { point: { x: number; y: number } }) => hover(event.point)
    map.on('click', click)
    map.on('mousemove', move)
    return () => {
      map.off('click', click)
      map.off('mousemove', move)
      map.getCanvas().style.cursor = ''
    }
  }, [map, isLoaded])
  return <FitButton label="Fit the building" onClick={() => whole(500)} />
}

/** Floor 1 has slabs a metre apart, so a thing on it stands on the one that is there. */
const heightAt = (scene: FloorScene, [x, z]: readonly number[]) =>
  scene.storey === '1' ? surface(scene, x, z) : storeyElevation(scene.storey) + 0.1
