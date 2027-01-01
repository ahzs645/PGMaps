import { readableTextColor } from '@pgmaps/geo-toolkit/scales/color'
import { markColour, markInk, markKinds, type CampusMark, type MarkKind } from './campusMarks'
import { isInside } from './areaShape'
import type { LabelBox } from './campusLabels'
import type { ClosedArea } from './campusRules'
import { areaColour, areaMiddle, areaWords, hatchLines } from './closedAreaView'
import type { Opening } from './doorOpenings'
import { BADGE, drawShutBadge, drawShutDoor } from './drawShut'
import type { FloorProjection } from './floorMesh'
import {
  storeyElevation,
  storeyName,
  venueOf,
  type FloorLabel,
  type FloorLine,
  type DisplayFloor,
  type Storey,
} from './mapFloors'
import { lineHeight, planColours, type PlanDrawing, type PlanStroke } from './drawing/planDrawing'
import { campusPalette, drawingColours, drawnColour, pathTypes, selectedRoomOpacity, signPlate } from './presentation'
import {
  chooseLabels,
  pinLabel,
  distanceTo,
  LIFTS_FROM,
  NEAR_ROUTE,
  showsFrom,
  type Box,
  type LabelCandidate,
  type LabelRank,
  type RoomLabel,
} from './roomLabels'
import { isOval, pinWithin } from './logoPins'
import type { ShutPlace } from './shutPlaces'
import type { JourneyFloors } from './tripShape'
import type { DoorJoin } from './outdoorVisibility'
import type { XY } from './walking'

type Point = readonly [number, number]

/** What a click on the overlay means. */
export type FloorHit =
  | { room: string; storey: Storey; unlisted?: boolean }
  | { mark: CampusMark; storey: Storey }
  | { go: Storey }

export interface OverlayRoute {
  floors: JourneyFloors
  joins?: DoorJoin[]
  /** The step being followed. */
  step?: number
  /** The route's colour on the floor, which differs when the walk also goes outdoors. */
  colour: string
  current: string
}

export interface OverlayState {
  scene: DisplayFloor
  layer: FloorProjection
  /** Screen pixels to a metre of floor. */
  scale: number
  dark: boolean
  route?: OverlayRoute
  projectGround?: (at: XY) => Point
  /** One colour for all of them, or that of its type for each with a `tone`. */
  paths?: readonly (FloorLine & { tone?: string })[]
  /** UNBC's floor plan drawing, or where it and our floor differ. */
  plan?: { strokes: readonly PlanStroke[]; rooms: PlanDrawing['rooms'] }
  /** What is blocked off now, on any floor. */
  areas?: readonly ClosedArea[]
  /** The doors that are shut and the lifts that are broken now, with each door's opening as it is drawn. */
  shut?: readonly { place: ShutPlace; opening?: Opening }[]
  /** Fills by room id, in place of the rooms' own colours. */
  tint?: ReadonlyMap<string, string>
  /** False leaves the rooms' names out. */
  labels?: boolean
  /** Labels of these ranks are left out. */
  without?: ReadonlySet<LabelRank>
  /** What some rooms are called in place of their own labels, by room number. */
  named?: ReadonlyMap<string, RoomLabel>
  /** The picture of a label's `mark`, once it can be drawn. */
  picture?: (mark: string) => HTMLImageElement | undefined
  /** The chosen place, by room number. */
  selected?: {
    storey: Storey
    id: string
    x: number
    z: number
    /** The other rooms of the same place, and what to call them all. */
    also?: readonly string[]
    name?: string
  }
  hovered?: FloorHit
  inspected?: string
  /** Exits, pay stations and the like, and how to draw the icon of each kind in a box of 24. */
  marks?: { all: readonly CampusMark[]; icon: (kind: MarkKind) => Path2D }
  /** What the pins outdoors and their names cover on screen. They stand over the floor, so a name under one hides. */
  outdoors?: readonly LabelBox[]
}

// Web map badges have white arrows in either appearance. Keep the
// uncertain service badge distinct from the regular lift and the doors.
export const liftBadge = { lift: '#773695', 'lift-unsure': drawingColours.liftUnsure }

const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
const names: Record<string, string> = { start: 'A', end: 'B' }

/** How each kind of label is written, so a landmark is read before the room beside it. */
const styles: Record<LabelRank, { font: string; line: number; strength: number }> = {
  landmark: { font: `700 13px ${FONT}`, line: 15, strength: 1 },
  amenity: { font: `700 9.5px ${FONT}`, line: 15, strength: 1 },
  room: { font: `600 11.5px ${FONT}`, line: 13.5, strength: 1 },
  detail: { font: `500 11px ${FONT}`, line: 13, strength: 0.9 },
  number: { font: `500 10.5px ${FONT}`, line: 13, strength: 0.8 },
  never: { font: `500 10.5px ${FONT}`, line: 13, strength: 0 },
}
const FADE = 160

/** How far each label has faded in, kept from frame to frame so none pops in or out. */
export interface LabelFades {
  at: number
  alpha: Map<string, number>
}
export const labelFades = (): LabelFades => ({ at: 0, alpha: new Map() })

/** An office's logo or icon, in pixels. Its name is under it. */
const MARK = 26
const sizes = new WeakMap<RoomLabel, { lines: string[]; width: number; height: number }>()
function measured(context: CanvasRenderingContext2D, label: RoomLabel) {
  let size = sizes.get(label)
  if (!size) {
    const { font, line } = styles[label.rank]
    context.font = font
    const lines = label.text.includes('\n') ? label.text.split('\n') : wrap(label.text)
    const width = Math.max(...lines.map((l) => context.measureText(l).width))
    size = label.rank === 'amenity' ? { lines, width: 22, height: 15 } : { lines, width, height: lines.length * line }
    if (label.mark) size = { lines, width: Math.max(width, MARK), height: size.height + MARK + 2 }
    sizes.set(label, size)
  }
  return size
}

/** Across and down, how many squares a floor is divided in to find the triangles over a place. */
const SQUARES = 48
/** The triangles of a floor and its rooms over each square of it: a floor has 150,000, and most are walls. */
function floorSquares({ frame, positions: p, indices, plain, storey }: DisplayFloor) {
  const most = (storeyElevation(storey) + 1.7) * frame.metre
  const low: number[] = []
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < plain; i += 3) {
    const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    if (Math.max(p[a + 2], p[b + 2], p[c + 2]) > most) continue
    low.push(i)
    x0 = Math.min(x0, p[a], p[b], p[c])
    y0 = Math.min(y0, p[a + 1], p[b + 1], p[c + 1])
    x1 = Math.max(x1, p[a], p[b], p[c])
    y1 = Math.max(y1, p[a + 1], p[b + 1], p[c + 1])
  }
  const square = (at: number, from: number, to: number) =>
    Math.max(0, Math.min(SQUARES - 1, Math.floor(((at - from) / (to - from || 1)) * SQUARES)))
  const squares: number[][] = Array.from({ length: SQUARES * SQUARES }, () => [])
  for (const i of low) {
    const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const left = square(Math.min(p[a], p[b], p[c]), x0, x1)
    const right = square(Math.max(p[a], p[b], p[c]), x0, x1)
    const bottom = square(Math.max(p[a + 1], p[b + 1], p[c + 1]), y0, y1)
    for (let row = square(Math.min(p[a + 1], p[b + 1], p[c + 1]), y0, y1); row <= bottom; row++)
      for (let column = left; column <= right; column++) squares[row * SQUARES + column].push(i)
  }
  return (x: number, y: number) => squares[square(y, y0, y1) * SQUARES + square(x, x0, x1)] ?? []
}

const heights = new WeakMap<
  DisplayFloor,
  { known: Map<string, number>; over: (x: number, y: number) => readonly number[] }
>()
/** The top of the floor or the room under a mark: Floor 1 has slabs a metre apart. */
export function surface(scene: DisplayFloor, x: number, z: number) {
  let own = heights.get(scene)
  if (!own) heights.set(scene, (own = { known: new Map(), over: floorSquares(scene) }))
  const key = x + ' ' + z
  const last = own.known.get(key)
  if (last !== undefined) return last
  const { frame, positions: p, indices, storey } = scene
  const [px, py] = frame.put(x, z, 0)
  let top = -Infinity
  for (const i of own.over(px, py)) {
    const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    const side = (m: number, n: number) => (p[n] - p[m]) * (py - p[m + 1]) - (p[n + 1] - p[m + 1]) * (px - p[m])
    const [s, t, u] = [side(a, b), side(b, c), side(c, a)]
    // A wall face has no area seen from above.
    if (Math.min(s, t, u) < 0 && Math.max(s, t, u) > 0) continue
    if (!(s + t + u)) continue
    top = Math.max(top, p[a + 2], p[b + 2], p[c + 2])
  }
  const height = Number.isFinite(top) ? top / frame.metre : storeyElevation(storey) + 0.1
  own.known.set(key, height)
  return height
}

interface AlongRoute {
  labels: Set<FloorLabel>
  near: (at: readonly number[]) => boolean
}
const passed = new WeakMap<DisplayFloor, AlongRoute & { floors: JourneyFloors }>()
/** What a trip goes past on this floor: its labels, and any other point. */
function alongRoute(scene: DisplayFloor, floors: JourneyFloors): AlongRoute {
  const last = passed.get(scene)
  if (last?.floors === floors) return last
  const { frame, storey } = scene
  const lines = floors.stretches
    .filter((s) => s.storey === storey)
    .map((s) => s.points.map(([x, z]) => frame.put(x, z, 0)))
  const near = ([x, y]: readonly number[]) => lines.some((line) => distanceTo(line, x, y) <= NEAR_ROUTE * frame.metre)
  const found = { floors, near, labels: new Set(scene.labels.filter((l) => near(l.at))) }
  passed.set(scene, found)
  return found
}

/**
 * Names, lifts, the route and the chosen place on one floor. They are placed with the floor layer's
 * own matrix, so they stay on an upper floor when the map is tilted; the map's markers stand on the
 * ground below it. `fading` asks for another frame.
 */
export function drawOverlay(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  states: readonly OverlayState[],
  fades: LabelFades,
): { hits: Hits; fading: boolean; chosen?: LabelBox } {
  context.clearRect(0, 0, width, height)
  context.lineJoin = context.lineCap = 'round'
  context.textBaseline = 'middle'
  context.textAlign = 'center'
  const hits: Hits = []
  const now = performance.now()
  const step = Math.min(48, now - fades.at) / FADE
  fades.at = now
  const before = fades.alpha
  fades.alpha = new Map()
  let fading = false
  let chosen: LabelBox | undefined
  for (const state of states) {
    const fade: Fade = {
      had: (key) => before.has(key),
      to(key, wanted) {
        const alpha = Math.max(0, Math.min(1, (before.get(key) ?? 0) + (wanted ? step : -step)))
        if (alpha > 0) fades.alpha.set(key, alpha)
        if (alpha !== (wanted ? 1 : 0)) fading = true
        return alpha
      },
    }
    const floor = drawFloor(context, width, height, state, fade)
    hits.push(...floor.hits)
    chosen ??= floor.own
  }
  return { hits, fading, chosen }
}
interface Fade {
  had: (key: string) => boolean
  to: (key: string, wanted: boolean) => number
}
/** Point-only destinations get a small target once the plan is close enough. */
const ROOMS_FROM = 5
/** The screen-space targets. Room surfaces are tested in the floor's coordinates. */
export type Hits = {
  box: Box
  hit: FloorHit | undefined
  drawn: boolean
  /** A blocked area, by its own shape on the screen. Its name has none. */
  area?: { id: string; ring?: Point[] }
}[]

function drawFloor(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: OverlayState,
  fade: Fade,
): { hits: Hits; own?: LabelBox } {
  const { scene, layer, scale, dark, route, selected } = state
  const { storey, frame } = scene
  const hits: Hits = []
  const taken: Box[] = []
  /** The chosen place with its label. */
  let own: LabelBox | undefined
  const colour = (c: string) => drawnColour(c, dark)
  const halo = dark ? 'rgba(20,27,31,.92)' : 'rgba(255,255,255,.95)'
  const ink = dark ? '#dfe9ec' : drawingColours.labelText
  const on = (at: readonly number[]) => layer.project(at, width, height)
  const visible = ([x, y]: Point, margin = 40) =>
    x > -margin && y > -margin && x < width + margin && y < height + margin
  const behind = (at: readonly number[]) => !!layer.behind?.(at)
  const free = (box: Box) => taken.every((t) => box.x1 < t.x0 || box.x0 > t.x1 || box.y1 < t.y0 || box.y0 > t.y1)
  const around = ([x, y]: Point, w: number, h: number): Box => ({
    x0: x - w / 2,
    y0: y - h / 2,
    x1: x + w / 2,
    y1: y + h / 2,
  })
  const place = (line: FloorLine) => {
    const base = storeyElevation(line.storey)
    return line.points.map(([x, z, up]) => on(frame.put(x, z, base + up)))
  }
  const sameVenue = (other: Storey) => venueOf(other) === venueOf(storey)

  function stroke(points: (Point | null)[], width: number, style: string) {
    context.beginPath()
    let pen = false
    for (const p of points) {
      if (!p) {
        pen = false
        continue
      }
      if (pen) context.lineTo(p[0], p[1])
      else context.moveTo(p[0], p[1])
      pen = true
    }
    context.lineWidth = width
    context.strokeStyle = style
    context.stroke()
  }
  function chip(at: Point, text: string, fill: string, hit?: FloorHit) {
    context.font = `600 11px ${FONT}`
    const box = around(at, context.measureText(text).width + 14, 22)
    context.beginPath()
    context.roundRect(box.x0, box.y0, box.x1 - box.x0, 22, 11)
    context.fillStyle = fill
    context.fill()
    context.lineWidth = 1.5
    context.strokeStyle = '#ffffff'
    context.stroke()
    // The dark floor filter turns the lift's navy chip pale blue.
    context.fillStyle = readableTextColor(fill)
    context.fillText(text, at[0], at[1] + 0.5)
    taken.push(box)
    if (hit) hits.push({ box, hit, drawn: true })
  }

  function badge(mark: CampusMark, [x, y]: Point, size: number) {
    context.beginPath()
    context.arc(x, y, size / 2, 0, 2 * Math.PI)
    context.fillStyle = markColour(mark, dark)
    context.fill()
    context.lineWidth = 1.5
    context.strokeStyle = markInk(dark)
    context.stroke()
    const zoom = (size * 0.62) / 24
    context.save()
    context.translate(x - 12 * zoom, y - 12 * zoom)
    context.scale(zoom, zoom)
    context.lineWidth = 2.4
    context.stroke(state.marks!.icon(mark.kind))
    context.restore()
  }
  const marks = (state.marks?.all ?? [])
    .filter((mark) => mark.floor === storey)
    .map((mark) => ({ mark, at: frame.put(...mark.at, surface(scene, ...mark.at)) }))

  if (state.tint) {
    // Room by room: two numbers of one suite share a shape, which a joint even-odd path would cancel.
    const paint = (area: { rings: readonly (readonly number[][])[] } | undefined, fill: string) => {
      const rings = area?.rings.map((ring) => ring.map(on))
      if (!rings?.some((ring) => ring.some((p) => p && visible(p))) || rings.some((ring) => ring.includes(null))) return
      context.beginPath()
      for (const ring of rings) {
        ring.forEach((p, i) => (i ? context.lineTo(...p!) : context.moveTo(...p!)))
        context.closePath()
      }
      context.fillStyle = fill
      context.fill('evenodd')
    }
    // A room without a figure loses its use's colour, which would read as a distance. Washrooms keep theirs.
    const washrooms = new Set(scene.labels.filter((l) => l.rank === 'amenity').map((l) => l.id))
    for (const [id, area] of scene.rooms)
      if (
        !state.tint.has(id) &&
        !washrooms.has(id) &&
        area.unlisted !== 'Washroom' &&
        (area.unlisted || !id.startsWith('cell-'))
      )
        paint(area, colour(drawingColours.rooms.other))
    for (const [id, fill] of state.tint) paint(scene.rooms.get(id), fill)
  }

  // On the floor and under the trip, so a line that goes round one is seen to.
  const blocked = state.areas?.filter((area) => area.floor === storey) ?? []
  const areaHits: Hits = []
  for (const area of blocked) {
    const ring = area.ring.map(([x, z]) => on(frame.put(x, z, storeyElevation(storey) + 0.1)))
    const points = ring.filter((p) => p !== null)
    if (points.length < ring.length || !points.length) continue
    const fill = areaColour(area)
    context.beginPath()
    points.forEach((p, i) => (i ? context.lineTo(...p) : context.moveTo(...p)))
    context.closePath()
    context.save()
    context.globalAlpha = 0.16
    context.fillStyle = fill
    context.fill()
    context.restore()
    context.lineWidth = 2
    context.strokeStyle = fill
    context.stroke()
    for (const line of hatchLines(area.ring, 0.6))
      stroke(
        line.map(([x, z]) => on(frame.put(x, z, storeyElevation(storey) + 0.1))),
        1.5,
        fill,
      )
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
    areaHits.push({
      box: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) },
      hit: undefined,
      drawn: false,
      area: { id: area.id, ring: points },
    })
  }

  const shut = state.shut?.filter(({ place }) => place.floor === storey) ?? []
  const onFloor = ([x, z]: XY) => on(frame.put(x, z, storeyElevation(storey) + 0.1))
  for (const { place, opening } of shut) if (opening) drawShutDoor(context, opening, onFloor, scale, place.look)

  const chosen = selected?.storey === storey ? selected : undefined
  const active = state.inspected ?? chosen?.id
  function highlight(id: string, active: boolean) {
    const area = scene.rooms.get(id)
    if (!area) return
    context.beginPath()
    for (const ring of area.groupRings ?? area.rings) {
      for (let i = 0; i < ring.length; i++) {
        const p = on(ring[i])
        if (!p) return
        if (i === 0) context.moveTo(...p)
        else context.lineTo(...p)
      }
      context.closePath()
    }
    context.save()
    // A neutral shade preserves the room-use tint underneath, including
    // on the dark map. The location chip stays above the shaded surface.
    context.fillStyle = '#000000'
    context.globalAlpha = active ? selectedRoomOpacity : selectedRoomOpacity / 2
    context.fill('evenodd')
    context.restore()
  }
  const hover = state.hovered
  const also = state.inspected ? [] : (chosen?.also ?? [])
  if (hover && 'room' in hover && hover.storey === storey && hover.room !== active && !also.includes(hover.room))
    highlight(hover.room, false)
  // Numbers in one suite share its surface. Shade it once.
  const shaded = new Set<unknown>()
  for (const id of active ? [active, ...also] : []) {
    const surface = scene.rooms.get(id)?.rings
    if (!surface || shaded.has(surface)) continue
    shaded.add(surface)
    highlight(id, true)
  }

  // Batch the network into one stroke below directions and labels. Only the
  // actually drawn floor supplies points, including during a floor change.
  for (const { lines, of, width: wide } of state.plan?.strokes ?? []) {
    context.beginPath()
    for (const line of lines) {
      const up = lineHeight(scene, state.plan!.rooms, line, (x, z) => surface(scene, x, z))
      let pen = false
      for (let i = 0; i < line.length; i += 2) {
        const p = on(frame.put(line[i], line[i + 1], up))
        if (p && pen) context.lineTo(p[0], p[1])
        else if (p) context.moveTo(p[0], p[1])
        pen = !!p
      }
    }
    context.lineWidth = wide
    context.strokeStyle = planColours[of][dark ? 'dark' : 'light']
    context.stroke()
  }
  if (state.paths) {
    const base = storeyElevation(storey)
    const tones = pathTypes.filter(({ kind }) => state.paths!.some((line) => line.tone === kind))
    const strokes = tones.length ? tones : [{ kind: undefined, colour: pathTypes[0].colour }]
    context.save()
    for (const { kind, colour } of strokes) {
      context.beginPath()
      const landings: Point[] = []
      for (const line of state.paths) {
        if (line.tone !== kind) continue
        let pen = false
        for (const [x, z, rise] of line.points) {
          const p = on(frame.put(x, z, base + rise))
          if (p) {
            if (line.points.length === 1) landings.push(p)
            else if (pen) context.lineTo(...p)
            else context.moveTo(...p)
          }
          pen = !!p
        }
      }
      context.strokeStyle = halo
      context.lineWidth = 3.5
      context.stroke()
      context.strokeStyle = colour[dark ? 1 : 0]
      context.lineWidth = 1.8
      context.setLineDash(kind === 'alternate' ? [5, 3] : [])
      context.stroke()
      context.setLineDash([])
      context.beginPath()
      for (const [x, y] of landings) {
        context.moveTo(x + 4, y)
        context.arc(x, y, 4, 0, 2 * Math.PI)
      }
      context.fillStyle = halo
      context.fill()
      context.stroke()
    }
    context.restore()
  }

  if (route) {
    const { stretches, thresholds, steps, start, end } = route.floors
    const casing = dark ? '#0b1f22' : '#ffffff'
    const leave = route.step === undefined ? undefined : steps[route.step]
    const step = leave?.arrival?.storey === storey ? leave.arrival : leave
    // The slab can cover the ground trace as it passes through a
    // vestibule. Continue on this floor from the sill to the indoor path.
    const here = [...stretches, ...thresholds].filter((s) => s.storey === storey)
    // Position the transfer button beside the visible flight.
    const turns: { joint: FloorLine['points'][number]; points: (Point | null)[] }[] = []
    for (const flight of steps) {
      if (!flight?.arrival || (flight.storey !== storey && flight.arrival.storey !== storey)) continue
      const departing = flight.storey === storey
      turns.push({
        joint: departing ? flight.points.at(-1)! : flight.arrival.points[0],
        points: place(departing ? flight : flight.arrival),
      })
    }
    // The terrain and the sill move by different amounts when the camera
    // tilts. Join their actual screen positions, sharing the threshold's cap.
    const joins = []
    for (const { threshold, ground, active } of route.joins ?? []) {
      if (threshold.storey !== storey || !state.projectGround) continue
      const door = place(threshold)
      const at = state.projectGround(ground)
      joins.push({ leg: [at, door.at(-1)!], door, active })
    }
    // The whole trip at a glance: broken lines go on along the floors above and below. A step has only its own.
    const whole = route.step === undefined
    const elsewhere = whole ? stretches.filter((s) => s.storey !== storey && sameVenue(s.storey)).map(place) : []
    if (elsewhere.length) {
      context.save()
      context.setLineDash([7, 7])
      for (const points of elsewhere) stroke(points, 7, casing)
      for (const points of elsewhere) stroke(points, 4, route.colour)
      context.restore()
    }
    for (const { leg } of joins) stroke(leg, 10, casing)
    for (const line of here) stroke(place(line), 9, casing)
    for (const { leg } of joins) stroke(leg, 6, campusPalette(dark).route.outdoors)
    for (const line of here) stroke(place(line), 5, route.colour)
    for (const { leg, door, active } of joins) {
      if (!active) continue
      const points = [...door, leg[0]]
      stroke(points, 11, casing)
      stroke(points, 7, route.current)
    }
    if (step?.storey === storey) {
      const points = place(step)
      if (step.points.length > 1) {
        stroke(points, 11, casing)
        stroke(points, 7, route.current)
      } else if (points[0]) {
        context.beginPath()
        context.arc(points[0][0], points[0][1], 9, 0, 2 * Math.PI)
        context.fillStyle = route.current
        context.fill()
        context.lineWidth = 3
        context.strokeStyle = casing
        context.stroke()
      }
    }
    for (const key of ['start', 'end'] as const) {
      const line = key === 'start' ? start : end
      if (!line || (line.storey !== storey && !(whole && sameVenue(line.storey)))) continue
      const solid = line.storey === storey
      const tip = key === 'start' ? line.points[0] : line.points.at(-1)!
      const at = on(frame.put(tip[0], tip[1], storeyElevation(line.storey) + tip[2]))
      if (!at || !visible(at)) continue
      context.beginPath()
      context.arc(at[0], at[1], 13, 0, 2 * Math.PI)
      context.fillStyle = solid ? drawingColours[key] : '#ffffff'
      context.fill()
      context.lineWidth = 2
      context.strokeStyle = solid ? '#ffffff' : drawingColours[key]
      context.stroke()
      context.font = `700 12px ${FONT}`
      context.fillStyle = solid ? '#ffffff' : drawingColours[key]
      context.fillText(names[key], at[0], at[1] + 0.5)
      taken.push(around(at, 30, 30))
    }
    // Where the route leaves this floor, the next one is a click away.
    stretches.forEach((line, i) => {
      if (line.storey !== storey) return
      for (const [other, tip] of [
        [stretches[i + 1], line.points.at(-1)!],
        [stretches[i - 1], line.points[0]],
      ] as const) {
        if (!other || other.storey === storey || !sameVenue(other.storey)) continue
        const at = on(frame.put(tip[0], tip[1], storeyElevation(storey) + tip[2]))
        if (!at || !visible(at)) continue
        const up = storeyElevation(other.storey) > storeyElevation(storey)
        const text = `${up ? '↑' : '↓'} ${other === stretches[i + 1] ? 'To' : 'From'} ${storeyName(other.storey)}`
        let spot: Point = [at[0], at[1] - 22]
        // Keep the floor switch beside the turn, clear of the two flights.
        const turn = turns.find(({ joint }) => joint[0] === tip[0] && joint[1] === tip[1])
        if (turn) {
          const xs = turn.points.flatMap((p) => (p ? [p[0]] : []))
          context.font = `600 11px ${FONT}`
          const half = context.measureText(text).width / 2 + 7
          const left = Math.min(at[0], ...xs) - half - 12
          const right = Math.max(at[0], ...xs) + half + 12
          const options = at[0] - left < right - at[0] ? [left, right] : [right, left]
          const x = options.find((v) => v > half && v < width - half && free(around([v, at[1]], 2 * half, 22)))
          if (x !== undefined) spot = [x, at[1]]
        }
        if (free(around(spot, 90, 22))) chip(spot, text, colour(drawingColours.lift), { go: other.storey })
      }
    })
  }

  if (state.inspected) {
    const area = scene.rooms.get(state.inspected)
    const at = area?.anchor && on(area.anchor)
    if (at && visible(at) && area.unlisted)
      chip(at, area.unlisted + ' · ' + storeyName(storey), drawingColours.selection)
  } else if (chosen) {
    const mark = marks.find((m) => m.mark.id === chosen.id)
    const text = scene.labels.find((l) => l.id === chosen.id)
    const at = on(mark?.at ?? text?.at ?? frame.put(chosen.x, chosen.z, storeyElevation(storey) + 0.1))
    if (at && visible(at)) {
      const shown = chosen.name ?? pinLabel(chosen.id, text, state.named?.get(chosen.id))
      if (mark) {
        badge(mark.mark, at, 28)
        hits.push({ box: around(at, 28, 28), hit: { mark: mark.mark, storey: storey as Storey }, drawn: true })
      } else {
        context.beginPath()
        context.arc(at[0], at[1], 7, 0, 2 * Math.PI)
        context.fillStyle = drawingColours.selection
        context.fill()
        context.lineWidth = 3
        context.strokeStyle = '#ffffff'
        context.stroke()
      }
      const size = mark ? 28 : 18
      taken.push(around(at, size, size))
      chip([at[0], at[1] - (mark ? 30 : 25)], shown, drawingColours.selection)
      const { x0, x1, y0 } = taken[taken.length - 1]
      const foot = at[1] + size / 2
      own = { x: at[0], y: (y0 + foot) / 2, width: x1 - x0, height: foot - y0 }
    }
  }

  for (const area of blocked) {
    const [x, z] = areaMiddle(area.ring)
    const at = on(frame.put(x, z, storeyElevation(storey) + 0.1))
    if (scale < ROOMS_FROM || !at || !visible(at) || !free(around(at, 90, 22))) continue
    chip(at, areaWords(area) + ' · ' + area.name, areaColour(area))
    areaHits.push({ box: taken[taken.length - 1], hit: undefined, drawn: false, area: { id: area.id } })
  }

  for (const { place, opening } of shut) {
    const at = onFloor(place.at)
    if (scale < LIFTS_FROM || !at || !visible(at)) continue
    // Beside the door, so that the door itself is seen.
    const badge: Point = opening ? [at[0], at[1] - BADGE] : at
    drawShutBadge(context, badge, place.look)
    taken.push(around(badge, BADGE + 2, BADGE + 2))
    const [reach, middle] = opening ? [30, [at[0], at[1] - BADGE / 2] as Point] : [24, at]
    areaHits.push({ box: around(middle, 26, reach), hit: undefined, drawn: false, area: { id: place.id } })
  }

  if (scale >= LIFTS_FROM)
    for (const lift of scene.lifts) {
      const at = on(lift.at)
      if (!at || !visible(at) || behind(lift.at)) continue
      const box = around(at, 18, 18)
      if (!free(box)) continue
      context.beginPath()
      context.roundRect(box.x0, box.y0, 18, 18, 4)
      context.fillStyle = lift.uncertain ? liftBadge['lift-unsure'] : liftBadge.lift
      context.fill()
      context.lineWidth = 1.5
      context.strokeStyle = '#ffffff'
      context.stroke()
      context.fillStyle = '#ffffff'
      for (const way of [-1, 1]) {
        context.beginPath()
        context.moveTo(at[0] - 4, at[1] + way * 1.8)
        context.lineTo(at[0] + 4, at[1] + way * 1.8)
        context.lineTo(at[0], at[1] + way * 6)
        context.fill()
      }
      taken.push(box)
    }

  const along = route && alongRoute(scene, route.floors)
  const seen: (LabelCandidate & { label: FloorLabel; key: string; lines: string[] })[] = []
  for (const label of scene.labels) {
    if (label.rank === 'never' || label.id === chosen?.id || chosen?.also?.includes(label.id)) continue
    const words = state.named?.get(label.id) ?? label
    // At campus scale most rooms cannot be picked or named yet. Keep fading labels until gone.
    const key = storey + ' ' + label.id
    const shown = fade.had(key)
    const left = state.labels === false || words.rank === 'never' || state.without?.has(words.rank)
    const tooSmall = left || (!shown && scale < showsFrom[words.rank])
    if (tooSmall && scale < ROOMS_FROM) continue
    const at = on(label.at)
    if (!at || !visible(at, 0) || behind(label.at)) continue
    const [x, y] = at
    // A room is as easy to pick without its label on show.
    if (storey !== '5' && !label.caption && scale >= ROOMS_FROM && !scene.rooms.has(label.id)) {
      const reach = Math.min(44, 2.2 * scale)
      hits.push({ box: around(at, reach, reach), hit: { room: label.id, storey }, drawn: false })
    }
    if (tooSmall || (along && label.rank !== 'landmark' && !along.labels.has(label))) continue
    seen.push({ ...words, ...measured(context, words), x, y, key, label, shown })
  }
  // Marks come after the rooms' own labels, so a washroom's sign stays where the two meet.
  const badges = marks.flatMap(({ mark, at }) => {
    const spot = mark.id !== chosen?.id && (!along || along.near(at)) && on(at)
    if (!spot || !visible(spot, 0) || behind(at)) return []
    const key = storey + ' mark ' + mark.id
    const rank: LabelRank = markKinds[mark.kind].group === 'feature' ? 'room' : 'amenity'
    // Two of a kind may stand side by side, so each has a text of its own.
    return [
      { item: mark, key, rank, text: mark.id, x: spot[0], y: spot[1], width: 20, height: 20, shown: fade.had(key) },
    ]
  })
  const covered = (state.outdoors ?? []).map(({ x, y, width: w, height: h }) => around([x, y], w, h))
  const kept = new Set(chooseLabels([...seen, ...badges], scale, [...taken, ...covered]))
  seen.forEach(({ label, rank, x, y, width: w, height: h, lines, key, mark }, i) => {
    const alpha = fade.to(key, kept.has(i))
    if (!alpha) return
    const { font, line, strength } = styles[rank]
    context.font = font
    context.globalAlpha = alpha * strength
    const box = around([x, y], w, h)
    if (rank === 'amenity') {
      const plate = signPlate(dark)
      context.beginPath()
      context.roundRect(box.x0, box.y0, w, h, 4)
      context.fillStyle = plate.fill
      context.fill()
      context.lineWidth = 1
      context.strokeStyle = plate.rim
      context.stroke()
      context.fillStyle = plate.text
      context.fillText(lines[0], x, y + 0.5)
    } else {
      const picture = mark && state.picture?.(mark)
      if (picture) {
        context.beginPath()
        const logo = mark.replace('logo/', '')
        const shape = pinWithin(logo, MARK)
        const oval = isOval(logo)
        if (oval) context.ellipse(x, box.y0 + MARK / 2, shape.width / 2, shape.height / 2, 0, 0, 2 * Math.PI)
        else context.roundRect(x - MARK / 2, box.y0, MARK, MARK, 6)
        const plate = signPlate(dark && !mark.startsWith('logo/'))
        context.fillStyle = plate.fill
        context.fill()
        context.lineWidth = 1
        context.strokeStyle = plate.rim
        context.stroke()
        const { naturalWidth: wide = 1, naturalHeight: tall = 1 } = picture
        const [across, down] = [wide, tall].map((side) => (side * (oval ? MARK : MARK - 8)) / Math.max(wide, tall, 1))
        context.drawImage(picture, x - across / 2, box.y0 + (MARK - down) / 2, across, down)
      }
      context.lineWidth = 3.5
      context.strokeStyle = halo
      context.fillStyle = ink
      lines.forEach((text, n) => {
        const row = y + (mark ? (MARK + 2) / 2 : 0) + (n - (lines.length - 1) / 2) * line
        context.strokeText(text, x, row)
        context.fillText(text, x, row)
      })
    }
    // A visible landmark also shields the room underneath it at a tilt.
    if (kept.has(i))
      hits.push({ box, hit: label.caption || storey === '5' ? undefined : { room: label.id, storey }, drawn: true })
  })
  badges.forEach(({ item: mark, key, x, y }, i) => {
    const on = kept.has(seen.length + i)
    const alpha = fade.to(key, on)
    if (!alpha) return
    context.globalAlpha = alpha
    badge(mark, [x, y], 20)
    if (on) hits.push({ box: around([x, y], 20, 20), hit: { mark, storey: storey as Storey }, drawn: true })
  })
  context.globalAlpha = 1
  hits.push(...areaHits)
  return { hits, own }
}

/** A long name on two lines, cut at the space nearest its middle. */
export function wrap(text: string): string[] {
  if (text.length < 17) return [text]
  const spaces = [...text.matchAll(/ /g)].map((m) => m.index)
  if (!spaces.length) return [text]
  const cut = spaces.reduce((a, b) => (Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a))
  return [text.slice(0, cut), text.slice(cut + 1)]
}

/** The blocked area at a point on the screen, unless something with a name of its own is over it. */
export function areaAt(hits: Hits, { x, y }: { x: number; y: number }): string | undefined {
  const within = ({ box }: Hits[number]) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1
  const found = hits.filter((h) => h.area && within(h) && (!h.area.ring || isInside([x, y], h.area.ring)))
  const name = found.find((h) => !h.area!.ring)
  return (name ?? (hits.some((h) => h.drawn && h.hit && within(h)) ? undefined : found[0]))?.area?.id
}

/** A label or route chip, then the actual room surface, then point-only destinations. */
export function pointed(
  hits: Hits,
  floors: Pick<OverlayState, 'layer' | 'scene'>[],
  { x, y }: { x: number; y: number },
): FloorHit | undefined {
  const found = hits.filter(({ box, drawn, area }) => {
    if (area) return false
    const slack = drawn ? 4 : 0
    return x >= box.x0 - slack && x <= box.x1 + slack && y >= box.y0 - slack && y <= box.y1 + slack
  })
  const label = found.find((h) => h.drawn)
  if (label) return label.hit
  for (const { layer, scene } of floors) {
    const room = layer.room(x, y)
    if (room && scene.storey !== '5') return { room, storey: scene.storey, unlisted: !!scene.rooms.get(room)?.unlisted }
  }
  const away = ({ box }: Hits[number]) => Math.hypot((box.x0 + box.x1) / 2 - x, (box.y0 + box.y1) / 2 - y)
  return found.sort((a, b) => away(a) - away(b))[0]?.hit
}
