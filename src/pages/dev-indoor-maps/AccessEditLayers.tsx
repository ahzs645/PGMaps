import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as Key,
  type PointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { useAtom, useAtomSet } from '@effect/atom-react'
import { mapSize } from '@pgmaps/geo-toolkit/map/map-size'
import { Check, DoorOpen, Move, Plus, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { keyBelongsElsewhere, type TargetLike } from '@/lib/geo/mapCameraKeys'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { useRead } from '@/lib/state/web/hooks'
import { cn } from '@/lib/utils'
import type { FittedTransformation } from '../dev-georeference/transforms'
import { freshId, putItem, ruleAt } from './accessDraft'
import {
  addArea,
  withRing,
  doorOfRoom,
  drawHint,
  measureOf,
  nearest,
  onMain,
  roomOrHallway,
  rounded,
  surfaceName,
  wallsOf,
  withoutLast,
  type Surface,
} from './accessMap'
import {
  addCorner,
  crossesDrawn,
  alongGround,
  middleOf,
  moveCorner,
  moveRing,
  outlineProblem,
  placeCorner,
  rectangle,
  removeCorner,
  shapeAt,
  wallDirection,
} from './areaDraw'
import type { XZ } from './areaShape'
import { areaState, doorState, newFence, type AreaFence, type ClosedArea, type DoorRule } from './campusRules'
import { areaColour, areaMiddle, hatchLines } from './closedAreaView'
import { climbKey } from './climbs'
import { linkSpots, openingOf, type DoorSpot } from './doorPlaces'
import { alongFence, ontoFence } from './fencePieces'
import type { FloorPicker } from './FloorLayers'
import { inBuilding } from './outdoorWalls'
import { venueFrame, venueOf, type DisplayStorey, type Storey } from './mapFloors'
import { drawingColours } from './presentation'
import { mapScale } from './roomLabels'
import {
  accessAtom,
  accessPlacesAtom,
  accessToolAtom,
  floorShapesAtom,
  floorShapesIdle,
  type AccessDraw,
} from './state/access'

/** How close a tap has to be to a door, a lift or a point of the hallways, in pixels. */
const REACH = 20
/** And to the first corner, to finish an area there. */
const CLOSE = 14
/** Corners go to a wall from this near on the screen, and never from further than this in metres. */
const SNAP = { pixels: 12, floor: 0.6, outdoors: 4 }
/** Sides shorter than this on the screen have no + of their own. */
const ROOM = 72
const ink = { chosen: drawingColours.selection, timed: '#0f766e', plain: '#64748b', link: '#0f766e' }

/** What the map is showing, from the campus map itself. */
export interface AccessView {
  fit: FittedTransformation
  floors: ReadonlyRef<FloorPicker | null>
  inside: boolean
  storey: DisplayStorey
}
type Screen = { x: number; y: number }
type Pixel = readonly [number, number]

/** The doors, areas, lifts and links on the map while they are edited, and the drawing of new ones. */
export default function AccessEditLayers({
  view,
  onChoose,
  onLook,
}: {
  view: AccessView
  /** Something was chosen, so a phone makes room for its form. */
  onChoose: () => void
  /** Brings places on a floor into view. */
  onLook: (storey: Storey, points: XZ[]) => void
}) {
  const { map, isLoaded } = useMap()
  const { data: desk } = useRead(accessAtom)
  const { data: places } = useRead(accessPlacesAtom)
  const act = useAtomSet(accessAtom)
  const [tool, setTool] = useAtom(accessToolAtom)
  const { part, chosen, picks, draw } = tool
  const surface: Surface | undefined = !view.inside ? 'outdoors' : view.storey === '5' ? undefined : view.storey
  const { data: shapes } = useRead(surface && surface !== 'outdoors' ? floorShapesAtom(surface) : floorShapesIdle)
  const rules = desk?.rules
  const area = part === 'areas' && !draw ? rules?.areas.find((a) => a.id === chosen) : undefined
  const spots = useMemo(
    () => [...linkSpots(rules?.links ?? []), ...(places?.spots.values() ?? [])].filter((s) => s.kind !== 'room'),
    [places, rules?.links],
  )
  const canvas = useRef<HTMLCanvasElement>(null)
  const handles = useRef(new Map<string, HTMLElement>())
  /** Where the pointer would put the next corner. */
  const aim = useRef<{ at: XZ; to?: 'corner' | 'wall'; closes?: boolean } | undefined>(undefined)
  /** An area's outline while a handle is dragged. It is a step for Undo only once it is let go. */
  const held = useRef<ClosedArea | undefined>(undefined)
  /** The handle that is pressed, and after it whether that press moved it. */
  const grip = useRef<{ start?: Screen; from?: XZ; dragged: boolean } | undefined>(undefined)
  const [entrances] = useState(() => venueFrame('main', view.fit))

  const scale = () => (map ? mapScale(map.getZoom(), map.getCenter().lat) : 1)
  function screenOf(on: Surface, at: XZ): Pixel | undefined {
    if (!map) return undefined
    if (on !== 'outdoors') return view.inside ? view.floors.current?.screenOf({ storey: on, at }) : undefined
    const { x, y } = map.project(at)
    return [x, y]
  }
  /** Seen from outside, an entrance is on the ground. */
  const doorScreen = (spot: Pick<DoorSpot, 'floor' | 'at' | 'kind'>) =>
    surface !== 'outdoors'
      ? spot.floor === surface
        ? screenOf(spot.floor, spot.at)
        : undefined
      : spot.kind === 'entrance'
        ? screenOf('outdoors', entrances.at(...spot.at))
        : undefined
  /** The place under a point of the screen: on `on` if that is known, and else on a floor or the ground beside it. */
  function placeAt(point: Screen, on?: Surface): { surface: Surface; at: XZ } | undefined {
    if (!map) return undefined
    const found = view.inside && on !== 'outdoors' ? view.floors.current?.pointAt(point) : undefined
    if (found) {
      const [x, z] = found.at
      if (on || inBuilding(venueFrame(venueOf(found.storey), view.fit).at(x, z)))
        return { surface: found.storey, at: [x, z] }
    }
    const { lng, lat } = map.unproject([point.x, point.y])
    return { surface: 'outdoors', at: [lng, lat] }
  }
  /** The place a corner would go, on a wall or straight on from the last one. */
  function corner(point: Screen, straight: boolean, last?: XZ, on?: Surface) {
    const place = placeAt(point, on)
    if (!place) return undefined
    const { to, from } = measureOf(place.surface)
    const reach = tool.snap
      ? Math.min(place.surface === 'outdoors' ? SNAP.outdoors : SNAP.floor, SNAP.pixels / scale())
      : 0
    const walls = wallsOf(place.surface, shapes)
    const found = placeCorner(to(place.at), { walls, reach, last: last && to(last), straight })
    return { surface: place.surface, at: from(found.at), to: found.to }
  }
  const box = (on: Surface, a: XZ, c: XZ) => {
    const { to, from } = measureOf(on)
    const start = to(a)
    const direction = wallDirection(wallsOf(on, shapes), start, on === 'outdoors' ? 80 : 25, to(c))
    return rectangle(start, to(c), direction).map(from)
  }
  const say = (said: string) => setTool({ ...tool, said })
  function finish(on: Surface, ring: XZ[], name?: string, fence?: AreaFence) {
    if (!rules) return
    try {
      const added = addArea(rules, on, ring, name, fence)
      act({ edit: () => added.rules })
      aim.current = undefined
      setTool({ part: 'areas', snap: tool.snap, show: tool.show, chosen: added.id })
      onChoose()
    } catch (error) {
      say(error instanceof Error ? error.message : 'This area cannot be used.')
    }
  }

  const stop = () => setTool({ part, snap: tool.snap, show: tool.show })
  function takeBack() {
    if (draw && 'corners' in draw) setTool({ ...tool, said: undefined, draw: withoutLast(draw) })
  }
  function finishNow() {
    if (!draw || !('corners' in draw) || !draw.surface) return
    if (draw.fence) finish(draw.surface, draw.corners, 'Fenced area', newFence)
    else finish(draw.surface, draw.corners)
  }

  /** One tap while something is being drawn. */
  function put(point: Screen, straight = false) {
    if (!draw || !rules) return
    if (draw.how === 'link') return linkPoint(draw, point)
    if (draw.how === 'room') {
      const place = placeAt(point)
      if (!place || place.surface === 'outdoors' || place.surface !== surface || !shapes)
        return say('Come closer until the rooms show, then tap one.')
      const found = roomOrHallway(shapes, place.at, draw.length)
      return found ? finish(place.surface, found.ring, found.name) : say('Tap inside a room or a hallway.')
    }
    const { corners } = draw
    const first = corners.length ? screenOf(draw.surface!, corners[0]) : undefined
    const near = first && Math.hypot(first[0] - point.x, first[1] - point.y) < CLOSE
    if (draw.how === 'corners' && near && corners.length > 2) return finish(draw.surface!, corners)
    const next = corner(point, straight, corners.at(-1), draw.surface)
    if (!next) return
    if (draw.surface && next.surface !== draw.surface)
      return say(`This area is on ${surfaceName(draw.surface)}. Show that again to carry on, or press Esc.`)
    if (draw.how === 'rectangle' && corners.length) return finish(next.surface, box(next.surface, corners[0], next.at))
    const { to } = measureOf(next.surface)
    if (crossesDrawn(corners.map(to), to(next.at))) return say('This side would cross another one.')
    setTool({ ...tool, said: undefined, draw: { ...draw, surface: next.surface, corners: [...corners, next.at] } })
  }
  function linkPoint(now: Extract<AccessDraw, { how: 'link' }>, point: Screen) {
    if (!surface || !onMain(surface)) return say('Show one of the main building’s floors first.')
    const at = nearest(places?.points.get(surface) ?? [], (p) => screenOf(surface, p), point, REACH)
    if (!at || !rules) return say('Tap one of the small points of the hallways.')
    if (!now.from) return setTool({ ...tool, said: undefined, draw: { how: 'link', from: { floor: surface, at } } })
    const { from } = now
    if (from.floor !== surface) return say('Both ends have to be on the same floor.')
    const metres = Math.hypot(at[0] - from.at[0], at[1] - from.at[1])
    if (metres < 0.05) return say('Tap another point for its other end.')
    if (metres > 50) return say('A link can be 50 m at most. Choose a nearer point.')
    const id = freshId(rules.links, 'new link')
    const [a, b] = rounded(surface, [from.at, at])
    act({ edit: (all) => putItem(all, 'links', { id, name: 'the new link', floor: surface, from: a, to: b }) })
    setTool({ part: 'links', snap: tool.snap, show: tool.show, chosen: id })
    onChoose()
  }
  /** One tap while nothing is: on a door, an area, a lift or a link. */
  function pick(point: Screen) {
    if (!rules || !surface) return
    const choose = (id?: string) => {
      if (id === chosen && !picks) return
      setTool({ ...tool, said: undefined, chosen: id })
      if (id) onChoose()
    }
    const place = placeAt(point)
    if (part === 'doors') {
      const spot =
        nearest(spots, doorScreen, point, REACH) ??
        (place && places && surface !== 'outdoors' ? doorOfRoom(places.spots, shapes, surface, place.at) : undefined)
      if (!spot) {
        const { surface: on, at } = place ?? {}
        const room = shapes && on === surface && at && shapeAt(shapes.rooms, at)
        return room ? say(`Directions have no door for ${room.id ?? 'this room'}, so it cannot have times.`) : undefined
      }
      if (!picks) return choose(spot.key)
      const without = picks.filter((key) => key !== spot.key)
      setTool({ ...tool, picks: without.length < picks.length ? without : [...picks, spot.key] })
    } else if (part === 'areas') {
      if (!place) return
      const { to } = measureOf(place.surface)
      const here = rules.areas.filter((a) => a.floor === place.surface).map((a) => ({ ...a, ring: a.ring.map(to) }))
      choose(shapeAt(here, to(place.at))?.id)
    } else if (part === 'outages') {
      const stops = (places?.climbs ?? []).flatMap((climb) =>
        climb.stops.filter((s) => s.floor === surface).map((stop) => ({ key: climbKey(climb.at), stop })),
      )
      const found = nearest(stops, ({ stop }) => screenOf(stop.floor, stop.at), point, REACH + 4)
      if (found) choose(found.key)
    } else {
      const links = linkSpots(rules.links).filter((l) => l.floor === surface)
      const found = nearest(links, (l) => screenOf(surface, l.at), point, REACH + 4)
      if (found) choose('link' in found.place ? found.place.link : undefined)
    }
  }

  const paint = useEffectEvent(() => {
    const context = canvas.current?.getContext('2d')
    if (!map || !context || !canvas.current) return
    const under = map.getCanvas()
    const { width, height } = mapSize(map)
    if (canvas.current.width !== under.width || canvas.current.height !== under.height) {
      canvas.current.width = under.width
      canvas.current.height = under.height
    }
    context.setTransform(under.width / width, 0, 0, under.height / height, 0, 0)
    context.clearRect(0, 0, width, height)
    if (!rules) return
    const now = new Date()
    const line = (points: (Pixel | undefined)[], closed = false) => {
      context.beginPath()
      points.forEach((p, i) => p && (i ? context.lineTo(...p) : context.moveTo(...p)))
      if (closed) context.closePath()
    }
    const outlined = (
      on: Surface,
      ring: XZ[],
      mode: ClosedArea['mode'],
      strong: boolean,
      now = true,
      hatched = true,
    ) => {
      const { to, from } = measureOf(on)
      const flat = ring.map(to)
      // Outdoors the lines go over the rise and fall of the ground.
      const drawn = (way: readonly XZ[], closed = false) =>
        (on === 'outdoors' ? alongGround(way, 2, closed) : way).map((p) => screenOf(on, from(p)))
      const points = drawn(flat, true)
      if (points.some((p) => !p)) return
      const colour = areaColour({ mode })
      context.save()
      context.globalAlpha = now ? 1 : 0.5
      line(points, true)
      context.fillStyle = colour + '29'
      context.fill()
      context.strokeStyle = strong ? ink.chosen : colour
      context.lineWidth = strong ? 3 : 2
      if (!now) context.setLineDash([6, 4])
      context.stroke()
      context.setLineDash([])
      context.strokeStyle = colour
      context.lineWidth = 1.5
      // Seen from far away the lines keep apart, or the area would be solid.
      const gap = Math.max(on === 'outdoors' ? 1.2 : 0.6, 8 / scale())
      // Not over a fence, which has to be seen while its gates are placed.
      for (const hatch of hatched ? hatchLines(flat, gap) : []) {
        line(drawn(hatch.map(([x, z]): XZ => [x, z])))
        context.stroke()
      }
      context.restore()
    }
    const dot = (at: Pixel, radius: number, fill: string, ring = '#ffffff') => {
      context.beginPath()
      context.arc(at[0], at[1], radius, 0, 2 * Math.PI)
      context.fillStyle = fill
      context.fill()
      context.lineWidth = 1.5
      context.strokeStyle = ring
      context.stroke()
    }
    const halo = (at: Pixel, radius: number) => {
      context.beginPath()
      context.arc(at[0], at[1], radius, 0, 2 * Math.PI)
      context.lineWidth = 3
      context.strokeStyle = ink.chosen
      context.stroke()
    }

    for (const item of rules.areas) {
      if (item.floor !== surface && item.floor !== 'outdoors') continue
      const ring = held.current?.id === item.id ? held.current.ring : item.ring
      let on = true
      try {
        on = areaState(item, now).on
      } catch {
        // Hours half typed. It is drawn as if it were on.
      }
      outlined(item.floor, ring, item.mode, item.id === area?.id, on, !item.fence)
    }

    if (part === 'doors' && surface) {
      // Far out the entrances would be one heap, and the doorways inside from not much closer.
      const [clear, big] = [scale() > 0.8, scale() > 5]
      for (const spot of spots) {
        const at = doorScreen(spot)
        const rule = ruleAt(rules, spot.place)
        const marked = picks ? picks.includes(spot.key) : spot.key === chosen
        if (!at || !(rule || marked || (spot.kind === 'entrance' ? clear : big))) continue
        if (marked) {
          const opening = shapes && surface !== 'outdoors' ? openingOf(shapes.openings, spot) : undefined
          const ends = opening?.map((p) => screenOf(spot.floor, p)) ?? []
          const [a, b] = [ends[0], ends.at(-1)]
          // Round the door itself, whose own colour stays in view, once it is wide enough on the screen.
          if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 12) {
            around(context, () => line(ends))
            if (!rule) continue
          } else halo(at, 11)
        }
        // One that is shut now has its lock.
        if (rule && isOpen(rule, now)) clock(context, at)
        else if (!rule) dot(at, 4, ink.plain)
      }
      const room =
        !picks && chosen?.startsWith('room:') ? [chosen] : (picks?.filter((k) => k.startsWith('room:')) ?? [])
      for (const key of room) {
        const spot = places?.spots.get(key)
        const at = spot && doorScreen(spot)
        if (at) {
          dot(at, 4, ink.chosen)
          halo(at, 9)
        }
      }
    }
    if (part === 'outages')
      for (const climb of places?.climbs ?? [])
        for (const stop of climb.stops) {
          const at = stop.floor === surface ? screenOf(stop.floor, stop.at) : undefined
          if (!at) continue
          if (climb.kind !== 'lift') dot(at, 5, ink.timed)
          if (climbKey(climb.at) === chosen) halo(at, 14)
        }
    if (part === 'links' && surface && onMain(surface)) {
      if (draw?.how === 'link' && scale() > 5)
        for (const p of places?.points.get(surface) ?? []) {
          const at = screenOf(surface, p)
          if (at) dot(at, 3, ink.plain)
        }
      for (const link of rules.links) {
        if (link.floor !== surface) continue
        const ends = [link.from, link.to].map((p) => screenOf(surface, p))
        line(ends)
        context.lineCap = 'round'
        context.lineWidth = link.id === chosen ? 7 : 4
        context.strokeStyle = link.id === chosen ? ink.chosen : ink.link
        context.stroke()
        for (const at of ends) if (at) dot(at, 4, ink.link)
      }
      const from = draw?.how === 'link' && draw.from?.floor === surface ? screenOf(surface, draw.from.at) : undefined
      if (from) {
        dot(from, 5, ink.chosen)
        halo(from, 10)
      }
    }

    if (draw && 'corners' in draw) {
      const { corners, surface: on = surface, how } = draw
      const next = aim.current
      if (on && corners.length) {
        const open = next && !next.closes ? [...corners, next.at] : corners
        const ring = how === 'rectangle' && next ? box(on, corners[0], next.at) : open
        if (ring.length > 2 && !outlineProblem(ring.map(measureOf(on).to))) outlined(on, ring, 'closed', true)
        else {
          line(ring.map((p) => screenOf(on, p)))
          context.strokeStyle = ink.chosen
          context.lineWidth = 3
          context.stroke()
        }
        corners.forEach((p, i) => {
          const at = screenOf(on, p)
          if (at) dot(at, !i && corners.length > 2 ? 7 : 5, ink.chosen)
          if (at && !i && next?.closes) halo(at, 12)
        })
      }
      const at = next && on && screenOf(on, next.at)
      if (at && next.to) halo(at, 7)
    }
    if (draw) {
      // The middle of the map, for the button that stands in for a tap.
      const [x, y] = [width / 2, height / 2]
      for (const [size, colour] of [
        [5, '#ffffff'],
        [2, ink.chosen],
      ] as const) {
        context.lineWidth = size
        context.strokeStyle = colour
        for (const arm of [
          [8, 0],
          [0, 8],
        ]) {
          line([
            [x - arm[0], y - arm[1]],
            [x + arm[0], y + arm[1]],
          ])
          context.stroke()
        }
      }
    }

    for (const element of handles.current.values()) element.style.visibility = 'hidden'
    if (!area || (area.floor !== surface && area.floor !== 'outdoors')) return
    const ring = held.current?.id === area.id ? held.current.ring : area.ring
    const move = (key: string, at?: Pixel) => {
      const element = handles.current.get(key)
      if (!element || !at) return
      element.style.visibility = 'visible'
      element.style.transform = `translate(${at[0]}px, ${at[1]}px) translate(-50%, -50%)`
    }
    const { to, from } = measureOf(area.floor)
    const flat = ring.map(to)
    ring.forEach((p, i) => {
      const [a, b] = [screenOf(area.floor, p), screenOf(area.floor, ring[(i + 1) % ring.length])]
      move('corner ' + i, a)
      if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > ROOM)
        move('side ' + i, screenOf(area.floor, from(middleOf(flat, i))))
    })
    const { fence } = held.current?.id === area.id ? held.current : area
    fence?.gates?.forEach((gate, i) => {
      const at = screenOf(area.floor, ontoFence(ring, gate.at, fence.open))
      // Over the fence, clear of the handle in the middle of a side.
      if (at) move('gate ' + i, [at[0], at[1] - 26])
    })
    const middle = screenOf(area.floor, from(areaMiddle(flat) as XZ))
    const corners = ring.flatMap((p) => [screenOf(area.floor, p) ?? []].filter((at) => at.length)) as Pixel[]
    if (!middle || !corners.length) return
    // Under a small area, so as not to cover its corners.
    const small = Math.min(...corners.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1]))) < 40
    move('all', small ? [middle[0], Math.max(...corners.map((p) => p[1])) + 28] : middle)
  })
  const repaint = () => map?.triggerRepaint()
  useEffect(() => {
    map?.triggerRepaint()
  }, [map, desk, tool, places, shapes, view])

  const click = useEffectEvent((point: Screen, straight: boolean) => (draw ? put(point, straight) : pick(point)))
  const move = useEffectEvent((point: Screen, straight: boolean) => {
    if (!draw || !('corners' in draw)) return
    const next = corner(point, straight && draw.how === 'corners', draw.corners.at(-1), draw.surface)
    const first =
      draw.how === 'corners' && draw.corners.length > 2 ? screenOf(draw.surface!, draw.corners[0]) : undefined
    const closes = !!first && Math.hypot(first[0] - point.x, first[1] - point.y) < CLOSE
    aim.current = next && (!draw.surface || next.surface === draw.surface) ? { ...next, closes } : undefined
    map?.triggerRepaint()
  })
  /** Pressing down starts a rectangle, and letting go somewhere else finishes it. */
  const press = useEffectEvent((point: Screen) => {
    if (draw?.how !== 'rectangle' || draw.corners.length) return undefined
    const start = corner(point, false)
    if (!start) return undefined
    setTool({ ...tool, said: undefined, draw: { ...draw, surface: start.surface, corners: [start.at] } })
    return start
  })
  const release = useEffectEvent((start: { surface: Surface; at: XZ }, point: Screen) => {
    const end = corner(point, false, undefined, start.surface)
    if (end?.surface === start.surface) finish(start.surface, box(start.surface, start.at, end.at))
  })
  const drawing = !!draw
  useEffect(() => {
    if (!map || !isLoaded) return
    type Event = { point: Screen; originalEvent: MouseEvent | TouchEvent; preventDefault: () => void }
    const shift = (e: Event) => 'shiftKey' in e.originalEvent && e.originalEvent.shiftKey
    let from: { start: { surface: Surface; at: XZ }; point: Screen } | undefined
    /** The click that ends the press which put the first corner down. */
    let used = 0
    const down = (e: Event) => {
      if ('touches' in e.originalEvent && e.originalEvent.touches.length > 1) return void (from = undefined)
      const start = press(e.point)
      if (!start) return
      from = { start, point: e.point }
      e.preventDefault()
    }
    const up = (e: Event) => {
      if (!from) return
      used = Date.now()
      const { start, point } = from
      from = undefined
      if (Math.hypot(e.point.x - point.x, e.point.y - point.y) > 6) release(start, e.point)
    }
    const over = (e: Event) => move(e.point, shift(e))
    const tap = (e: Event) => {
      if (Date.now() - used > 300) click(e.point, shift(e))
    }
    const draws = () => paint()
    map.on('render', draws)
    map.on('click', tap)
    map.on('mousemove', over)
    map.on('touchmove', over)
    map.on('mousedown', down)
    map.on('touchstart', down)
    map.on('mouseup', up)
    map.on('touchend', up)
    map.triggerRepaint()
    return () => {
      map.off('render', draws)
      map.off('click', tap)
      map.off('mousemove', over)
      map.off('touchmove', over)
      map.off('mousedown', down)
      map.off('touchstart', down)
      map.off('mouseup', up)
      map.off('touchend', up)
    }
  }, [map, isLoaded])
  useEffect(() => {
    if (!map || !drawing) return
    const under = map.getCanvas()
    under.style.cursor = 'crosshair'
    // A second tap close by is the next corner. Shift is for straight lines, not a box to zoom to.
    map.doubleClickZoom.disable()
    map.boxZoom.disable()
    return () => {
      under.style.cursor = ''
      map.doubleClickZoom.enable()
      map.boxZoom.enable()
    }
  }, [map, drawing])

  // While something is drawn. The rest are the editor's own keys.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || keyBelongsElsewhere(e.target as TargetLike | null)) return
    const button = e.target instanceof HTMLElement && !!e.target.closest('button, a')
    if (draw && e.key === 'Escape') stop()
    else if (draw && 'corners' in draw && e.key === 'Enter' && !button) {
      if (draw.how === 'corners') finishNow()
    } else if (draw && 'corners' in draw && (e.key === 'Backspace' || e.key === 'Delete')) takeBack()
    else return
    e.preventDefault()
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  // The panel's buttons that stand in for a tap at the middle of the map, or for Enter.
  const middle = useEffectEvent(() => {
    if (!map) return
    const { clientWidth, clientHeight } = map.getCanvas()
    put({ x: clientWidth / 2, y: clientHeight / 2 })
  })
  const end = useEffectEvent(() => finishNow())
  const { press: pressed } = tool
  useEffect(() => {
    if (pressed?.what === 'middle') middle()
    else if (pressed?.what === 'finish') end()
  }, [pressed])

  /** Brings what is chosen into view. False while it is not known where that is. */
  const look = useEffectEvent(() => {
    if (!map || !rules || !chosen) return false
    const go = (on: Surface, points: XZ[]) => {
      if (on !== 'outdoors') onLook(on, points)
      else {
        const [lng, lat] = [0, 1].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length)
        map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 18), duration: 500 })
      }
      return true
    }
    if (part === 'areas') {
      const found = rules.areas.find((a) => a.id === chosen)
      return !!found && go(found.floor, found.ring)
    }
    if (part === 'links') {
      const found = rules.links.find((l) => l.id === chosen)
      return !!found && go(found.floor, [found.from, found.to])
    }
    if (part === 'doors') {
      const spot = places?.spots.get(chosen) ?? linkSpots(rules.links).find((s) => s.key === chosen)
      return !!spot && go(spot.floor, [spot.at])
    }
    const stops = places?.climbs.find((c) => climbKey(c.at) === chosen)?.stops ?? []
    // The floor on show, if it stops there.
    const stop = stops.find((s) => s.floor === surface) ?? stops[0]
    return !!stop && go(stop.floor, [stop.at])
  })
  const { show } = tool
  const shown = useRef<number>(undefined)
  useEffect(() => {
    if (isLoaded && show && show !== shown.current && look()) shown.current = show
  }, [show, places, isLoaded])

  if (!map || !isLoaded) return null
  const save = (next: ClosedArea, field?: string) => {
    const wrong = outlineProblem(next.ring.map(measureOf(next.floor).to))
    if (wrong) say(wrong + ' It was put back.')
    else {
      if (tool.said) setTool({ ...tool, said: undefined })
      act({ edit: (all) => putItem(all, 'areas', next), field })
    }
  }
  const change = (ring: XZ[], field?: string) => {
    if (area) save(withRing(area, rounded(area.floor, ring)), field)
  }
  /** The area with one of its gates somewhere else along the fence. */
  const withGate = (i: number, place: (at: XZ) => XZ): ClosedArea | undefined =>
    area?.fence?.gates && {
      ...area,
      fence: {
        ...area.fence,
        gates: area.fence.gates.map((gate, k) =>
          k === i ? { ...gate, at: rounded(area.floor, [place(gate.at)])[0] } : gate,
        ),
      },
    }
  /** The area as a drag of a handle leaves it. */
  function dragged(key: string, point: Screen, from: XZ | undefined, straight: boolean) {
    if (!area) return undefined
    if (key.startsWith('gate ')) {
      const place = placeAt(point, area.floor)
      if (!place || !from || place.surface !== area.floor) return undefined
      const { at } = place
      return withGate(Number(key.slice(5)), (was) =>
        ontoFence(area.ring, [was[0] + at[0] - from[0], was[1] + at[1] - from[1]], area.fence?.open),
      )
    }
    const ring = moved(key, point, from, straight)
    return ring && withRing(area, rounded(area.floor, ring))
  }
  /** The outline with one of its handles moved to a point of the screen. */
  function moved(key: string, point: Screen, from: XZ | undefined, straight: boolean): XZ[] | undefined {
    if (!area) return undefined
    const [kind, n] = key.split(' ')
    const i = Number(n)
    const { ring } = area
    const { to, from: back } = measureOf(area.floor)
    if (kind === 'all') {
      const place = placeAt(point, area.floor)
      if (!place || !from || place.surface !== area.floor) return undefined
      const [a, b] = [to(from), to(place.at)]
      return moveRing(ring.map(to), [b[0] - a[0], b[1] - a[1]]).map(back)
    }
    const before = ring[kind === 'corner' ? (i + ring.length - 1) % ring.length : i]
    const next = corner(point, straight, before, area.floor)
    if (next?.surface !== area.floor) return undefined
    return kind === 'corner' ? moveCorner(ring, i, next.at) : addCorner(ring, i, next.at)
  }
  const nudge = (e: Key, key: string) => {
    if (!area) return
    const [kind, n] = key.split(' ')
    if ((e.key === 'Delete' || e.key === 'Backspace') && kind === 'corner') {
      e.preventDefault()
      e.stopPropagation()
      if (area.ring.length < 4) return say('An area needs three corners or more.')
      return change(removeCorner(area.ring, Number(n)))
    }
    const ways: Record<string, XZ> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const way = ways[e.key]
    if (!way || kind === 'side') return
    e.preventDefault()
    e.stopPropagation()
    // Along the walls, whichever way they run, and towards the side of the screen the arrow points at.
    const { to, from } = measureOf(area.floor)
    const flat = area.ring.map(to)
    const origin = flat[Number(n) || 0]
    const lies = wallDirection(wallsOf(area.floor, shapes), origin, 80) ?? 0
    const step = (e.shiftKey ? 1 : 0.1) * (area.floor === 'outdoors' ? 5 : 1)
    const start = screenOf(area.floor, from(origin))
    const options = [0, 1, 2, 3].map((k): XZ => {
      const angle = lies + (k * Math.PI) / 2
      return [Math.cos(angle) * step, Math.sin(angle) * step]
    })
    const towards = ([u, v]: XZ) => {
      const end = screenOf(area.floor, from([origin[0] + u * 20, origin[1] + v * 20]))
      return start && end
        ? ((end[0] - start[0]) * way[0] + (end[1] - start[1]) * way[1]) /
            Math.hypot(end[0] - start[0], end[1] - start[1])
        : 0
    }
    const by = options.reduce((a, b) => (towards(b) > towards(a) ? b : a))
    const ring =
      kind === 'all' ? moveRing(flat, by) : moveCorner(flat, Number(n), [origin[0] + by[0], origin[1] + by[1]])
    change(ring.map(from), 'nudge ' + area.id + key)
  }
  const within = (e: PointerEvent) => {
    const { left, top } = map.getCanvas().getBoundingClientRect()
    return { x: e.clientX - left, y: e.clientY - top }
  }
  const drags = (key: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      const start = within(e)
      grip.current = { start, from: placeAt(start, area?.floor)?.at, dragged: false }
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const hold = grip.current
      if (!hold?.start || !area) return
      const point = within(e)
      if (!hold.dragged && Math.hypot(point.x - hold.start.x, point.y - hold.start.y) < 4) return
      hold.dragged = true
      held.current = dragged(key, point, hold.from, e.shiftKey) ?? held.current
      repaint()
    },
    onPointerUp: () => {
      const next = held.current
      letGo()
      if (next) save(next)
    },
    onPointerCancel: letGo,
  })
  function letGo() {
    if (grip.current) grip.current.start = undefined
    held.current = undefined
    repaint()
  }
  const handle = (key: string) => (element: HTMLButtonElement | null) => {
    if (element) handles.current.set(key, element)
    else handles.current.delete(key)
  }
  const round = 'pointer-events-auto absolute left-0 top-0 touch-none rounded-full border-2 shadow-md outline-none'
  return createPortal(
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="access-overlay">
      <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />
      {/* A phone's panel is away while the map is drawn on. */}
      {(draw || tool.said) && (
        <div className="pointer-events-auto absolute inset-x-2 bottom-2 z-40 space-y-2 rounded-lg border bg-background p-3 text-sm text-foreground shadow-lg md:hidden">
          <p role="status">{tool.said ?? (draw && drawHint(draw))}</p>
          <div className="flex flex-wrap gap-2">
            {draw?.how === 'corners' && (
              <Button size="sm" disabled={draw.corners.length < 3} onClick={finishNow}>
                <Check /> Finish
              </Button>
            )}
            {draw && 'corners' in draw && (
              <Button size="sm" variant="outline" disabled={!draw.corners.length} onClick={takeBack}>
                <Undo2 /> Last corner
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={draw ? stop : () => setTool({ ...tool, said: undefined })}>
              <X /> {draw ? 'Cancel' : 'Close'}
            </Button>
          </div>
        </div>
      )}
      {area && (
        <>
          {area.ring.map((_, i) => (
            <button
              key={'side ' + i}
              ref={handle('side ' + i)}
              type="button"
              aria-label={'Add a corner after corner ' + (i + 1)}
              data-testid="area-side"
              className={cn(
                round,
                'grid size-5 cursor-grab place-items-center border bg-background text-foreground focus-visible:ring-2 focus-visible:ring-foreground',
              )}
              onClick={(e) => {
                // A drag of it has added the corner already. A key press has no pointer.
                if (e.detail && grip.current?.dragged) return
                const { to, from } = measureOf(area.floor)
                change(addCorner(area.ring, i, from(middleOf(area.ring.map(to), i))))
              }}
              {...drags('side ' + i)}
            >
              <Plus className="size-3" />
            </button>
          ))}
          {area.ring.map((_, i) => (
            <button
              key={'corner ' + i}
              ref={handle('corner ' + i)}
              type="button"
              aria-label={`Corner ${i + 1} of ${area.ring.length}. Arrow keys move it, Delete removes it.`}
              data-testid="area-corner"
              data-own-delete
              className={cn(
                round,
                'size-5 cursor-grab border-white focus-visible:ring-2 focus-visible:ring-foreground',
              )}
              style={{ background: ink.chosen }}
              onKeyDown={(e) => nudge(e, 'corner ' + i)}
              onDoubleClick={() =>
                area.ring.length > 3 ? change(removeCorner(area.ring, i)) : say('An area needs three corners or more.')
              }
              {...drags('corner ' + i)}
            />
          ))}
          {area.fence?.gates?.map((_, i) => (
            <button
              key={'gate ' + i}
              ref={handle('gate ' + i)}
              type="button"
              aria-label={`Gate ${i + 1}. The left and right arrow keys move it along the fence.`}
              title="Drag the gate along the fence"
              data-testid="area-gate"
              className={cn(
                round,
                'grid size-7 cursor-grab place-items-center border-white text-white focus-visible:ring-2 focus-visible:ring-foreground',
              )}
              style={{ background: ink.timed }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                e.stopPropagation()
                const by = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 0.5)
                const next = withGate(i, (at) => alongFence(area.ring, at, by, area.fence?.open))
                if (next) save(next, `nudge ${area.id} gate ${i}`)
              }}
              {...drags('gate ' + i)}
            >
              <DoorOpen className="size-4" />
            </button>
          ))}
          <button
            ref={handle('all')}
            type="button"
            aria-label={'Move ' + area.name + '. Arrow keys move it.'}
            title="Drag to move the whole area"
            data-testid="area-move"
            className={cn(
              round,
              'grid size-8 cursor-move place-items-center border-white text-white focus-visible:ring-2 focus-visible:ring-foreground',
            )}
            style={{ background: ink.chosen }}
            onKeyDown={(e) => nudge(e, 'all')}
            {...drags('all')}
          >
            <Move className="size-4" />
          </button>
        </>
      )}
    </div>,
    map.getContainer(),
  )
}

/** Whether a door is open. One whose times are half typed counts as open, for its clock to show. */
function isOpen(rule: DoorRule, now: Date) {
  try {
    return doorState(rule, now).open
  } catch {
    return true
  }
}

/** A line around a line, with nothing drawn over what is between. */
function around(context: CanvasRenderingContext2D, trace: () => void) {
  context.save()
  context.lineCap = 'round'
  trace()
  context.lineWidth = 18
  context.strokeStyle = ink.chosen
  context.stroke()
  context.globalCompositeOperation = 'destination-out'
  context.lineWidth = 12
  context.stroke()
  context.restore()
}

/** A door with times of its own: a small clock. */
function clock(context: CanvasRenderingContext2D, [x, y]: Pixel) {
  context.beginPath()
  context.arc(x, y, 8, 0, 2 * Math.PI)
  context.fillStyle = ink.timed
  context.fill()
  context.lineWidth = 1.5
  context.strokeStyle = '#ffffff'
  context.stroke()
  context.beginPath()
  context.moveTo(x, y - 4.5)
  context.lineTo(x, y)
  context.lineTo(x + 3.2, y + 1.6)
  context.stroke()
}
