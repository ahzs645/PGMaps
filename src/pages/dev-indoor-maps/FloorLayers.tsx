import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from 'react'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { useRead } from '@/lib/state/web/hooks'
import type { FittedTransformation } from '../dev-georeference/transforms'
import type { Campus, Floor } from './campus'
import type { FacilityLevel } from './facilityRoutes'
import { floorLayer, type FloorLayer } from './floorLayer'
import { drawOverlay, labelFades, type Hits, type FloorHit, type OverlayRoute, type OverlayState } from './floorOverlay'
import {
  facilityFloorScene,
  mainFloorScene,
  storeyName,
  venueFrame,
  venues,
  type FloorScene,
  type Storey,
  type Venue,
  type VestibuleMode,
} from './mapFloors'
import { mapScale } from './roomLabels'
import { floorAtom, interiorAtom } from './state/web'

export type Storeys = Record<Venue, Storey>

/** Tells a path under a floor whether the click belongs to the floor. */
export interface FloorPicker {
  covers: (at: [lng: number, lat: number]) => boolean
  /** Each exterior waits for its own floor, including when another venue failed to load. */
  cover: (venue: Venue) => number
  /** Use the drawing actually on screen while its replacement loads. */
  storey: (venue: Venue) => Storey | undefined
}

interface DrawnFloor {
  scene: FloorScene
  layer: FloorLayer
  previous?: FloorLayer
}

function coverage(floor?: DrawnFloor) {
  return floor ? Math.max(floor.layer.opacity(), floor.previous?.opacity() ?? 0) : 0
}

/**
 * The floors on show, one for each building, drawn in place. They mount before they are wanted
 * (`shown` is false) so their files are already here when the map comes close enough to see inside.
 */
export function FloorLayers({
  campus,
  fit,
  dark,
  storeys,
  shown,
  steps,
  wallDoorsOnly,
  vestibuleMode,
  route,
  selected,
  onHit,
  onCover,
  ref,
}: {
  campus: Campus
  fit: FittedTransformation
  dark: boolean
  storeys: Storeys
  shown: boolean
  /** The theatres' steps instead of a flat floor. */
  steps: boolean
  wallDoorsOnly: boolean
  vestibuleMode: VestibuleMode
  route?: OverlayRoute
  selected?: OverlayState['selected']
  onHit: (hit: FloorHit) => void
  /** The floor covering the main building while a new selection loads. */
  onCover: (storey: Storey | undefined) => void
  ref?: Ref<FloorPicker>
}) {
  const { map, isLoaded } = useMap()
  const main = useRead(floorAtom(storeys.main as Floor))
  const others = useRead(interiorAtom)
  const frames = useMemo(() => new Map(venues.map((v) => [v, venueFrame(v, fit)])), [fit])
  const mainScene = useMemo(
    () =>
      main.data &&
      mainFloorScene(
        storeys.main as Floor,
        main.data,
        campus.directory,
        frames.get('main')!,
        dark,
        wallDoorsOnly,
        vestibuleMode,
      ),
    [main.data, storeys.main, campus, frames, dark, wallDoorsOnly, vestibuleMode],
  )
  const floors = others.data?.buildings.flatMap((b) => b.floors)
  const scene = (venue: '14' | '11') => {
    const floor = floors?.find((f) => f.id === storeys[venue])
    return floor && { floor, level: storeys[venue] as FacilityLevel, frame: frames.get(venue)! }
  }
  const sport = scene('14')
  const lab = scene('11')
  const sportScene = useMemo(
    () => sport && facilityFloorScene(sport.level, sport.floor, sport.frame, dark),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parts are what change
    [sport?.level, sport?.floor, sport?.frame, dark],
  )
  const labScene = useMemo(
    () => lab && facilityFloorScene(lab.level, lab.floor, lab.frame, dark),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parts are what change
    [lab?.level, lab?.floor, lab?.frame, dark],
  )
  const drawn = useRef(new Map<Venue, DrawnFloor>())
  const hits = useRef<Hits>([])
  const hovered = useRef<FloorHit | undefined>(undefined)
  const inspected = useRef<{ scene: FloorScene; id: string } | undefined>(undefined)
  const visibleLayers = useRef<DrawnFloor[]>([])
  const [fades] = useState(labelFades)
  const ready = useRef<Storey | undefined>(undefined)

  // Each building keeps its last floor until the next one is here, then shows the new one over it.
  useVenueLayer('main', shown, mainScene, steps, drawn)
  useVenueLayer('14', shown, sportScene, false, drawn)
  useVenueLayer('11', shown, labScene, false, drawn)

  const overlay = useEffectEvent((context: CanvasRenderingContext2D, width: number, height: number) => {
    const visible = [...drawn.current.values()].filter((floor) => coverage(floor) > 0)
    visibleLayers.current = shown ? visible : []
    if (!shown || (inspected.current && !visible.some((f) => f.scene === inspected.current?.scene)))
      inspected.current = undefined
    const main = drawn.current.get('main')
    const covered = shown && coverage(main) === 1 ? main?.scene.storey : undefined
    if (covered !== ready.current) {
      ready.current = covered
      onCover(covered)
    }
    if (!visible.length) {
      if (context.canvas.style.opacity !== '0') {
        context.canvas.style.opacity = '0'
        hits.current = []
        fades.alpha.clear()
      }
      return
    }
    const scale = mapScale(map!.getZoom(), map!.getCenter().lat)
    const states = visible.map(({ scene, layer }) => ({
      scene,
      layer,
      scale,
      dark,
      route,
      selected,
      hovered: hovered.current,
      inspected: inspected.current?.scene === scene ? inspected.current.id : undefined,
    }))
    const { hits: found, fading } = drawOverlay(context, width, height, states, fades)
    hits.current = shown ? found : []
    if (fading) map!.triggerRepaint()
    const opacity = String(Math.max(...visible.map(coverage)))
    if (context.canvas.style.opacity !== opacity) context.canvas.style.opacity = opacity
  })
  useImperativeHandle(
    ref,
    () => ({
      covers: (at) => !!map && !!pointed(hits.current, visibleLayers.current, map.project(at)),
      cover: (venue) => coverage(drawn.current.get(venue)),
      storey: (venue) => drawn.current.get(venue)?.scene.storey,
    }),
    [map],
  )
  const choose = useEffectEvent((hit: FloorHit) => onHit(hit))
  const leave = useEffectEvent(() => {
    if (ready.current) onCover(undefined)
  })
  useEffect(() => () => leave(), [])

  useEffect(() => {
    if (!map || !isLoaded) return
    const under = map.getCanvas()
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.className = 'pointer-events-none absolute inset-0 size-full'
    canvas.dataset.testid = 'floor-overlay'
    // Straight after the map's own canvas, so its markers stay on top.
    under.after(canvas)
    const context = canvas.getContext('2d')!
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = under
      if (canvas.width !== under.width || canvas.height !== under.height) {
        canvas.width = under.width
        canvas.height = under.height
      }
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
      overlay(context, width, height)
    }
    const at = (point: { x: number; y: number }) => pointed(hits.current, visibleLayers.current, point)
    let pointing = false
    const click = (e: { point: { x: number; y: number } }) => {
      const hit = at(e.point)
      const scene =
        hit && 'room' in hit && hit.unlisted && visibleLayers.current.find((f) => f.scene.storey === hit.storey)?.scene
      if (scene || inspected.current) {
        inspected.current = scene ? { scene, id: hit.room } : undefined
        map.triggerRepaint()
      }
      if (hit) choose(hit)
    }
    const hover = (hit?: FloorHit) => {
      const before = hovered.current
      if (
        before &&
        hit &&
        'room' in before &&
        'room' in hit &&
        before.storey === hit.storey &&
        before.room === hit.room
      )
        return
      hovered.current = hit
      if (before || hit) map.triggerRepaint()
      const over = !!hit
      if (over === pointing) return
      pointing = over
      under.style.cursor = over ? 'pointer' : ''
    }
    const move = (e: { point: { x: number; y: number } }) => {
      if (!map.isMoving()) hover(at(e.point))
    }
    const clear = () => hover()
    map.on('render', draw)
    map.on('click', click)
    map.on('mousemove', move)
    map.on('movestart', clear)
    map.on('mouseout', clear)
    map.triggerRepaint()
    return () => {
      map.off('render', draw)
      map.off('click', click)
      map.off('mousemove', move)
      map.off('movestart', clear)
      map.off('mouseout', clear)
      hovered.current = undefined
      if (pointing) under.style.cursor = ''
      canvas.remove()
    }
  }, [map, isLoaded])
  useEffect(() => {
    if (selected || route) inspected.current = undefined
    map?.triggerRepaint()
  }, [map, route, selected, shown, dark])

  const problem = shown && (main.error ? main : others.error ? others : undefined)
  if (problem)
    return (
      <div
        role="status"
        data-map-chrome
        className="absolute left-3 top-32 flex items-center gap-2 rounded-lg border bg-background p-2 text-xs shadow"
      >
        {main.error ? storeyName(storeys.main) : 'The other buildings’ floors'} could not be opened
        <Button size="xs" variant="outline" onClick={problem.retry}>
          Retry
        </Button>
      </div>
    )
  return null
}

/** A label or route chip, then the actual room surface, then point-only destinations. */
function pointed(hits: Hits, floors: DrawnFloor[], { x, y }: { x: number; y: number }): FloorHit | undefined {
  const found = hits.filter(({ box, drawn }) => {
    const slack = drawn ? 4 : 0
    return x >= box.x0 - slack && x <= box.x1 + slack && y >= box.y0 - slack && y <= box.y1 + slack
  })
  const label = found.find((h) => h.drawn)
  if (label) return label.hit
  for (const { layer, scene } of floors) {
    const room = layer.room(x, y)
    if (room) return { room, storey: scene.storey, unlisted: !!scene.rooms.get(room)?.unlisted }
  }
  const away = ({ box }: Hits[number]) => Math.hypot((box.x0 + box.x1) / 2 - x, (box.y0 + box.y1) / 2 - y)
  return found.sort((a, b) => away(a) - away(b))[0]?.hit
}

function useVenueLayer(
  venue: Venue,
  shown: boolean,
  scene: FloorScene | undefined,
  steps: boolean,
  held: RefObject<Map<Venue, DrawnFloor>>,
) {
  const { map, isLoaded } = useMap()
  const count = useRef(0)
  useEffect(() => {
    if (!map || !isLoaded || !scene) return
    const drawn = held.current
    const layer = floorLayer(`unbc-floor-${venue}-${count.current++}`, scene)
    const current = { scene, layer, previous: drawn.get(venue)?.layer }
    map.addLayer(layer)
    drawn.set(venue, current)
    if (!current.previous) return
    // Only a change of drawing retires a layer. Zooming back out keeps the buffers ready.
    const retire = () => {
      map.off('render', clear)
      const id = current.previous?.id
      current.previous = undefined
      if (id && map.getLayer(id)) map.removeLayer(id)
    }
    const clear = () => {
      if (layer.settled()) retire()
    }
    map.on('render', clear)
    return retire
  }, [map, isLoaded, scene, venue, held])
  useEffect(() => {
    const floor = held.current.get(venue)
    floor?.layer.setShown(shown)
    if (!shown) floor?.previous?.setShown(false)
    floor?.layer.setSteps(steps)
  }, [map, isLoaded, steps, shown, scene, venue, held])
  useEffect(() => {
    if (!map || !isLoaded) return
    const drawn = held.current
    return () => {
      const last = drawn.get(venue)
      drawn.delete(venue)
      if (last && map.getLayer(last.layer.id)) map.removeLayer(last.layer.id)
    }
  }, [map, isLoaded, venue, held])
}
