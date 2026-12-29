/**
 * What moves or can be pressed on the live view, drawn on a canvas over the floors: walks, markers, doors, camera
 * views and floor names. Every place goes through the floor's own projection, so it stays on a lifted floor.
 */
import type { ClosedArea } from '../campusRules'
import { hatchLines } from '../closedAreaView'
import type { Doorway } from '../doorOpenings'
import { storeyElevation, type FloorLine, type FloorScene } from '../mapFloors'
import type { XY } from '../walking'
import { livePath, type LiveIcon } from './liveIcons'

type Point = readonly [number, number]

export interface LiveLine {
  line: readonly FloorLine[]
  colour: string
  width?: number
  dash?: boolean
}
export interface LiveMark {
  id: string
  storey: string
  at: readonly number[]
  icon?: LiveIcon
  /** One or two characters in place of an icon. */
  text?: string
  colour: string
  /** Written beside it. */
  label?: string
  chosen?: boolean
  /** One of many: drawn smaller, under the others. */
  small?: boolean
  /** A camera's view: its middle in degrees clockwise from up the plan, its angle and its reach in metres. */
  view?: { facing: number; angle: number; reach: number }
  /** On the way to another floor. */
  climb?: { storey: string; at: readonly number[]; share: number }
}
export interface LiveDoor {
  id: string
  storey: string
  at: XY
  /** The doorway as it is drawn, with its sill above the floor's zero. `doorPanels` stands the door in it. */
  doorway?: Doorway
  open?: boolean
  colour: string
  chosen?: boolean
}
interface LiveArc {
  from: { storey: string; at: XY }
  to: XY
  colour: string
}
/** A room picked out by its own outline, or by a dot where the drawing has none for it. */
interface LiveRoom {
  storey: string
  id: string
  at: readonly number[]
  colour: string
  label?: string
}
export interface LivePicture {
  rooms?: readonly LiveRoom[]
  lines?: readonly LiveLine[]
  marks?: readonly LiveMark[]
  doors?: readonly LiveDoor[]
  arcs?: readonly LiveArc[]
  areas?: readonly { storey: string; ring: XY[]; colour: string }[]
}
export type LiveHit = { mark: string } | { door: string } | { floor: string }
export type LiveHits = { x: number; y: number; reach: number; hit: LiveHit }[]

interface PaintView {
  floors: readonly { floor: string; scene: FloorScene }[]
  project: (floor: string, at: readonly number[]) => Point | null
  /** Height above the datum of the floor or the room top at a place. */
  heightAt: (scene: FloorScene, at: readonly number[]) => number
  /** Screen pixels to a metre. */
  scale: number
  dark: boolean
  /** The floors are apart, so each has its name beside it. */
  apart: boolean
  names: ReadonlyMap<string, string>
  /** The corners of the building in its own metres. */
  corners: readonly XY[]
  width: number
  height: number
}
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

/** Pixels to a metre from which a door is large enough to see without a dot on it. */
const PANELS = 5
const middleOf = ([a, b]: Doorway['line']): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

const sizeOf = ({ chosen, small }: LiveMark) => (chosen ? 30 : small ? 17 : 23)

export function paintLive(context: CanvasRenderingContext2D, view: PaintView, pictures: readonly LivePicture[]) {
  const { width, height, dark, scale, apart } = view
  context.clearRect(0, 0, width, height)
  context.lineJoin = context.lineCap = 'round'
  context.textBaseline = 'middle'
  const hits: LiveHits = []
  const scenes = new Map(view.floors.map(({ floor, scene }) => [floor, scene]))
  const halo = dark ? 'rgba(20,27,31,.92)' : 'rgba(255,255,255,.95)'
  const ink = dark ? '#dfe9ec' : '#203f49'
  /** `up` is above the floor's own zero. Without it the place is on whatever is there. */
  function on(storey: string, [x, z]: readonly number[], up?: number): Point | null {
    const scene = scenes.get(storey)
    if (!scene) return null
    const elevation = up === undefined ? view.heightAt(scene, [x, z]) : storeyElevation(scene.storey) + up
    return view.project(storey, scene.frame.put(x, z, elevation))
  }
  const seen = ([x, y]: Point, margin = 40) => x > -margin && y > -margin && x < width + margin && y < height + margin
  function trace(points: readonly (Point | null)[]) {
    context.beginPath()
    let pen = false
    for (const p of points) {
      if (p) {
        if (pen) context.lineTo(p[0], p[1])
        else context.moveTo(p[0], p[1])
      }
      pen = !!p
    }
  }
  function stroke(points: readonly (Point | null)[], size: number, colour: string, dash: number[] = []) {
    trace(points)
    context.setLineDash(dash)
    context.lineWidth = size
    context.strokeStyle = colour
    context.stroke()
    context.setLineDash([])
  }
  function words(text: string, [x, y]: Point, strong = false) {
    context.font = `${strong ? 700 : 600} 11.5px ${FONT}`
    context.textAlign = 'center'
    context.lineWidth = 3.5
    context.strokeStyle = halo
    context.strokeText(text, x, y)
    context.fillStyle = ink
    context.fillText(text, x, y)
  }

  for (const { areas } of pictures)
    for (const { storey, ring, colour } of areas ?? []) {
      // Level, at the height of the floor or the room top in its middle: Floor 1 has slabs a metre apart.
      const scene = scenes.get(storey)
      if (!scene) continue
      const middle = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length)
      const up = view.heightAt(scene, middle) - storeyElevation(scene.storey) + 0.02
      const points = ring.map((p) => on(storey, p, up))
      if (points.includes(null) || !points.length) continue
      trace([...points, points[0]])
      context.globalAlpha = 0.16
      context.fillStyle = colour
      context.fill()
      context.globalAlpha = 1
      for (const line of hatchLines(ring as ClosedArea['ring'], 1.6))
        stroke(
          line.map((p) => on(storey, p, up)),
          1.5,
          colour,
        )
      stroke([...points, points[0]], 2, colour)
    }

  for (const { rooms } of pictures)
    for (const { storey, id, at, colour } of rooms ?? []) {
      const rings = scenes.get(storey)?.rooms.get(id)?.rings
      if (rings)
        for (const ring of rings) {
          const points = ring.map((p) => view.project(storey, p))
          for (const [size, ink] of [
            [6, halo],
            [3, colour],
          ] as const)
            stroke([...points, points[0]], size, ink)
        }
      const p = !rings && on(storey, at)
      if (!p) continue
      context.beginPath()
      context.arc(p[0], p[1], 6, 0, 2 * Math.PI)
      context.fillStyle = colour
      context.fill()
    }

  for (const { doors } of pictures)
    for (const { id, storey, at, doorway, colour, chosen } of doors ?? []) {
      const p = doorway
        ? on(storey, middleOf(doorway.line), doorway.sill + (scale > PANELS ? 0.3 : 0.05))
        : on(storey, at)
      if (!p || !seen(p, 0)) continue
      // Close up the door itself stands in the drawing.
      if (!doorway || scale <= PANELS) {
        context.beginPath()
        context.arc(p[0], p[1], chosen ? 6 : scale > 3 ? 3.2 : 2.2, 0, 2 * Math.PI)
        context.fillStyle = colour
        context.fill()
        if (chosen || scale > 3) {
          context.lineWidth = 1
          context.strokeStyle = halo
          context.stroke()
        }
      }
      if (chosen) {
        context.beginPath()
        context.arc(p[0], p[1], 13, 0, 2 * Math.PI)
        context.lineWidth = 2.5
        context.strokeStyle = colour
        context.stroke()
      }
      hits.push({ x: p[0], y: p[1], reach: 12, hit: { door: id } })
    }

  for (const { lines } of pictures)
    for (const { line, colour, width: size = 5, dash } of lines ?? []) {
      const parts = line.map(({ storey, points }) => points.map(([x, z, up]) => on(storey, [x, z], up + 0.05)))
      for (const points of parts) stroke(points, size + 3, halo)
      for (const points of parts) stroke(points, size, colour, dash ? [size * 1.6, size * 1.8] : [])
      // Between floors that are apart, straight up the stairs or the lift.
      if (apart)
        parts.slice(1).forEach((points, i) => {
          const [a, b] = [parts[i].at(-1), points[0]]
          if (!a || !b || line[i].storey === line[i + 1].storey) return
          stroke([a, b], 2.5, colour, [3, 6])
        })
    }

  for (const { arcs } of pictures)
    for (const { from, to, colour } of arcs ?? []) {
      const [a, b] = [on(from.storey, from.at), on(from.storey, to)]
      if (!a || !b || (!seen(a) && !seen(b))) continue
      context.beginPath()
      context.moveTo(a[0], a[1])
      context.quadraticCurveTo(
        (a[0] + b[0]) / 2,
        Math.min(a[1], b[1]) - 0.35 * Math.hypot(a[0] - b[0], a[1] - b[1]),
        b[0],
        b[1],
      )
      context.lineWidth = 1.5
      context.strokeStyle = colour
      context.globalAlpha = 0.65
      context.stroke()
      context.globalAlpha = 1
    }

  const taken: { x: number; y: number; half: number }[] = []
  if (apart)
    for (const { floor } of view.floors) {
      const corners = view.corners.map((corner) => on(floor, corner, 0)).filter((p) => p !== null)
      if (!corners.length) continue
      // On the left of the floor, at the height of its left corner.
      const [x, y] = corners.reduce((a, b) => (b[0] < a[0] ? b : a))
      const text = view.names.get(floor) ?? floor
      context.font = `600 12px ${FONT}`
      const wide = context.measureText(text).width + 18
      const at: Point = [Math.max(wide / 2 + 8, x - wide / 2 + 10), y]
      context.beginPath()
      context.roundRect(at[0] - wide / 2, at[1] - 12, wide, 24, 6)
      context.fillStyle = dark ? '#1d282d' : '#ffffff'
      context.fill()
      context.lineWidth = 1
      context.strokeStyle = dark ? '#4a5c64' : '#c3ced3'
      context.stroke()
      context.textAlign = 'center'
      context.fillStyle = ink
      context.fillText(text, at[0], at[1] + 0.5)
      hits.push({ x: at[0], y: at[1], reach: 20, hit: { floor } })
      taken.push({ x: at[0], y: at[1], half: wide / 2 })
    }

  const placed = pictures.flatMap(({ marks }) =>
    (marks ?? []).flatMap((mark) => {
      let p = on(mark.storey, mark.at, mark.at.length > 2 ? mark.at[2] + 0.05 : undefined)
      if (mark.climb) {
        const next = on(mark.climb.storey, mark.climb.at, mark.climb.at[2] + 0.05)
        const { share } = mark.climb
        // One floor at a time shows only the end that is on it.
        if (p && next) p = [p[0] + share * (next[0] - p[0]), p[1] + share * (next[1] - p[1])]
        else if (share > 0.5) p = next
      }
      return p && seen(p) ? [{ mark, p }] : []
    }),
  )
  // Lower on the screen is nearer, and the chosen one is over them all.
  placed.sort(
    (a, b) =>
      Number(!!a.mark.chosen) - Number(!!b.mark.chosen) ||
      Number(!!b.mark.small) - Number(!!a.mark.small) ||
      a.p[1] - b.p[1],
  )
  for (const { mark } of placed) {
    if (!mark.view) continue
    const { facing, angle, reach } = mark.view
    const [x, z] = mark.at
    const edge = Array.from({ length: 13 }, (_, i): XY => {
      const way = ((facing - angle / 2 + (angle * i) / 12) * Math.PI) / 180
      return [x + reach * Math.sin(way), z - reach * Math.cos(way)]
    })
    const points = [[x, z] as XY, ...edge].map((at) => on(mark.storey, at, 0.2))
    if (points.includes(null)) continue
    trace([...points, points[0]])
    context.globalAlpha = mark.chosen ? 0.4 : 0.2
    context.fillStyle = mark.colour
    context.fill()
    context.globalAlpha = 1
  }
  // Nearest first, so a name that would lie over another one's is the one left out.
  const named = new Set<LiveMark>()
  const nameAt = ({ mark, p }: (typeof placed)[number]): Point => [p[0], p[1] - sizeOf(mark) / 2 - 9]
  for (const one of [...placed].reverse()) {
    const { mark } = one
    if (!mark.label) continue
    const [x, y] = nameAt(one)
    context.font = `600 11.5px ${FONT}`
    const box = { x, y, half: context.measureText(mark.label).width / 2 + 3 }
    if (taken.some((t) => Math.abs(t.y - box.y) < 16 && Math.abs(t.x - box.x) < t.half + box.half)) continue
    taken.push(box)
    named.add(mark)
  }
  for (const { mark, p } of placed) {
    const [x, y] = p
    const size = sizeOf(mark)
    context.beginPath()
    context.arc(x, y, size / 2, 0, 2 * Math.PI)
    context.fillStyle = mark.colour
    context.fill()
    context.lineWidth = 2
    context.strokeStyle = '#ffffff'
    context.stroke()
    if (mark.icon) {
      const zoom = (size * 0.6) / 24
      context.save()
      context.translate(x - 12 * zoom, y - 12 * zoom)
      context.scale(zoom, zoom)
      context.lineWidth = 2.4
      context.stroke(livePath(mark.icon))
      context.restore()
    } else if (mark.text) {
      context.font = `700 ${mark.chosen ? 13 : 11.5}px ${FONT}`
      context.textAlign = 'center'
      context.fillStyle = '#ffffff'
      context.fillText(mark.text, x, y + 0.5)
    }
    if (mark.label && named.has(mark)) words(mark.label, nameAt({ mark, p }), mark.chosen)
    hits.push({ x, y, reach: Math.max(mark.small ? 12 : 18, size / 2 + 3), hit: { mark: mark.id } })
  }
  for (const { rooms } of pictures)
    for (const { storey, at, label } of rooms ?? []) {
      const p = label && on(storey, at)
      if (p) words(label, [p[0], p[1] - 14], true)
    }
  return hits
}

/** What is under a point: the nearest thing within reach, and a marker before a door. */
export function liveHit(hits: LiveHits, { x, y }: { x: number; y: number }): LiveHit | undefined {
  const near = hits
    .map(({ hit, reach, ...at }, i) => ({ hit, i, away: Math.hypot(at.x - x, at.y - y), reach }))
    .filter(({ away, reach }) => away <= reach)
  near.sort((a, b) => Number('door' in a.hit) - Number('door' in b.hit) || a.away - b.away || b.i - a.i)
  return near[0]?.hit
}
