/**
 * Floor plans on paper: a page for the campus and one for each floor, as drawing operations in points.
 * `floorPlanFile.ts` writes them as a PDF or as SVG. Everything is a line, an area or text, and reads
 * without its colours. No DOM.
 */
import { segmentMeetsBox } from '@/lib/mapSheet/callouts'
import { boxesMeet, rectRing, type DrawOp, type Point } from '@/lib/mapSheet/drawOps'
import { ICONS, type IconId } from '@/lib/mapSheet/icons'
import { paperSize } from '@/lib/mapSheet/layout'
import { formatScale, metresPerPoint, scaleBar } from '@/lib/mapSheet/scale'
import { iconOps } from '@/lib/mapSheet/symbols'
import { textWidth, wrapText, type SheetFontStyle } from '@/lib/mapSheet/textMetrics'
import { venueNames, venueOf, storeyName, type DisplayFloor, type DisplayStorey, type Venue } from './mapFloors'
import { drawingColours } from './presentation'
import type { XY } from './walking'

export type PlanPaper = 'letter' | 'legal' | 'tabloid'
/** The shared sheets have no legal paper. */
export const planPaperSize = (paper: PlanPaper, orientation: 'portrait' | 'landscape') =>
  paper !== 'legal'
    ? paperSize(paper, orientation)
    : orientation === 'portrait'
      ? { width: 612, height: 1008 }
      : { width: 1008, height: 612 }
/** Something to add to a floor, such as a first aid kit. */
export interface PlanSymbol {
  kind: string
  /** In the legend, once for each kind. */
  label: string
  /** One of the shared map symbols, or one or two letters. */
  icon: IconId | (string & {})
  /** Lines in a box of 24, drawn in white in place of the icon. */
  outline?: readonly Point[][]
  /** Behind the outline. */
  colour?: string
  /** Drawn in place of the outline, but not in the legend. */
  number?: string
  /** Words beside it on the floor, a row each. */
  caption?: readonly string[]
  /** The floor drawing's own metres: x right, z down the plan. Outdoors, longitude and latitude. */
  position: XY
  floor: DisplayStorey | 'outdoors'
}
/** A way in from outdoors, from the room to the door. */
export interface PlanExit {
  floor: DisplayStorey
  points: readonly XY[]
}
export interface PlanFloor {
  storey: DisplayStorey
  /** Even-odd areas in metres. */
  walls: Point[][][]
  walkways: Point[][][]
  stairs: Point[][][]
  treads: Point[][][]
  doors: Point[][][]
  rooms: { id: string; rings: Point[][] }[]
  labels: { id: string; lines: string[]; at: Point }[]
  lifts: Point[]
  exits: Point[][]
  /** Turns the plan's up towards north, in degrees clockwise. */
  north: number
  bounds: { x: number; y: number; w: number; h: number }
}

export const PLAN_NOTICE =
  'This is a map from PGMaps, not an official evacuation plan. It does not show every exit. In an emergency, follow the signs in the building.'
export const CAMPUS = 'UNBC Prince George'

const EXIT = '#0f7a3d'
const WALL = '#3a3a3a'
const LINE = '#8a8a8a'
const WALKWAY = '#e9edf0'
const STAIRS = '#d3d3d3'
const INK = '#111111'
const MARGIN = 28
const HEAD = 44
const FOOT = 82

const rgb = (colour: string) => parseInt(colour.slice(1), 16)
const parts = {
  walls: [drawingColours.wallTop, drawingColours.glassFrame],
  walkways: [drawingColours.walkway, drawingColours.floor],
  stairs: [drawingColours.stairs],
  treads: [drawingColours.treads],
  doors: [drawingColours.opening, '#83b9eb'],
} as const
type Part = keyof typeof parts
const partOf = new Map(
  (Object.keys(parts) as Part[]).flatMap((part) => parts[part].map((colour): [number, Part] => [rgb(colour), part])),
)

/**
 * The edges of a set of triangles, joined into rings. An edge that two triangles share is inside and
 * goes. Corners are in whole centimetres.
 */
export function outlines(triangles: readonly (readonly [XY, XY, XY])[]): Point[][] {
  const edges = new Map<string, number>()
  const seen = new Set<string>()
  for (const [a, ...others] of triangles) {
    let [b, c] = others
    const turn = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if (!turn) continue
    if (turn < 0) [b, c] = [c, b]
    const [p, q, r] = [a, b, c].map(([x, y]) => x + ',' + y)
    // The same triangle twice would cancel itself in an even-odd fill.
    const id = [p, q, r].sort().join(' ')
    if (seen.has(id)) continue
    seen.add(id)
    for (const [from, to] of [
      [p, q],
      [q, r],
      [r, p],
    ]) {
      const back = edges.get(to + ' ' + from)
      if (!back) edges.set(from + ' ' + to, (edges.get(from + ' ' + to) ?? 0) + 1)
      else if (back === 1) edges.delete(to + ' ' + from)
      else edges.set(to + ' ' + from, back - 1)
    }
  }
  const out = new Map<string, string[]>()
  for (const [edge, count] of edges) {
    const [from, to] = edge.split(' ')
    for (let i = 0; i < count; i++) out.set(from, [...(out.get(from) ?? []), to])
  }
  const rings: Point[][] = []
  for (const [start, ways] of out)
    while (ways.length) {
      const ring: Point[] = []
      for (let at = start; ; ) {
        const next = out.get(at)?.pop()
        if (!next) break
        ring.push(at.split(',').map((v) => Number(v) / 100) as Point)
        at = next
        if (at === start) break
      }
      const plain = straight(ring)
      if (plain.length > 2) rings.push(plain)
    }
  return rings
}
/** A ring without the corners that do not turn. */
const straight = (ring: readonly Point[]) =>
  ring.filter(([x, y], i) => {
    const [a, b] = ring.at(i - 1)!
    const [c, d] = ring[(i + 1) % ring.length]
    return Math.abs((x - a) * (d - y) - (c - x) * (y - b)) > 1e-6
  })

/** What a floor's drawing holds, on paper: flat, and by what it is rather than by its colour. */
export function readPlan(scene: DisplayFloor, exits: readonly PlanExit[]): PlanFloor {
  const { frame, positions, colours, indices, labels, lifts, storey } = scene
  const { metre } = frame
  const [ox, oy] = frame.put(0, 0, 0)
  const [ax, ay] = frame.put(1, 0, 0).map((v, i) => v - [ox, oy, 0][i])
  const [bx, by] = frame.put(0, 1, 0).map((v, i) => v - [ox, oy, 0][i])
  const turn = ax * by - bx * ay
  const local = (x: number, y: number): Point => [
    ((x - ox) * by - (y - oy) * bx) / turn,
    ((y - oy) * ax - (x - ox) * ay) / turn,
  ]
  const cm = (v: number): XY => {
    const [x, z] = local(positions[v], positions[v + 1])
    return [Math.round(x * 100), Math.round(z * 100)]
  }
  // Areas of one colour and height do not overlap. Others may, as a walkway over its floor does.
  const layers = new Map<string, [XY, XY, XY][]>()
  for (let i = 0; i < scene.plain; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3]
    const colour = (colours[a] << 16) | (colours[a + 1] << 8) | colours[a + 2]
    const part = partOf.get(colour)
    if (!part) continue
    const h = positions[a + 2]
    if (Math.abs(positions[b + 2] - h) > 0.002 * metre || Math.abs(positions[c + 2] - h) > 0.002 * metre) continue
    const key = [part, colour, Math.round(h / metre / 0.05)].join(' ')
    const list = layers.get(key) ?? []
    if (!list.length) layers.set(key, list)
    list.push([cm(a), cm(b), cm(c)])
  }
  const areas: Record<Part, Point[][][]> = { walls: [], walkways: [], stairs: [], treads: [], doors: [] }
  for (const [key, triangles] of layers) {
    const rings = outlines(triangles)
    if (rings.length) areas[key.split(' ')[0] as Part].push(rings)
  }
  const rooms = [...scene.rooms].map(([id, { rings }]) => ({
    id,
    rings: rings.map((ring) => ring.map(([x, y]) => local(x, y))),
  }))
  // The way to north, in the plan's own metres.
  const [nx, nz] = local(ox, oy - metre)
  const corners = [...areas.walls.flat(2), ...areas.walkways.flat(2), ...rooms.flatMap((room) => room.rings.flat())]
  const [xs, ys] = [corners.map((p) => p[0]), corners.map((p) => p[1])]
  const least = (list: number[]) => list.reduce((a, b) => Math.min(a, b), Infinity)
  const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b), -Infinity)
  const [x, y] = [least(xs), least(ys)]
  return {
    storey,
    ...areas,
    rooms,
    labels: labels
      .filter((label) => label.rank !== 'never')
      .map(({ id, text, omitId, caption, at }) => {
        const lines = text.split('\n').filter((line) => line !== id)
        // A number is what the door says, so it comes with every name.
        const number = omitId || caption || !/^\d\d-/.test(id) || /^\d\d-[A-Z]/.test(id) ? [] : [id]
        return {
          id,
          lines: [...lines.filter((line) => line !== 'Entrance / exit'), ...number],
          at: local(at[0], at[1]),
        }
      }),
    lifts: lifts.map(({ at }) => local(at[0], at[1])),
    exits: exits.filter((e) => e.floor === storey).map((e) => e.points.map(([x, z]): Point => [x, z])),
    north: (Math.atan2(nx, -nz) * 180) / Math.PI,
    bounds: { x, y, w: most(xs) - x, h: most(ys) - y },
  }
}

export interface PlanPage {
  width: number
  height: number
  ops: DrawOp[]
  title: string
}
export interface PageOptions {
  paper: PlanPaper
  date: string
  page?: number
  pages?: number
}

export const text = (
  x: number,
  y: number,
  value: string,
  size: number,
  more: Partial<Extract<DrawOp, { op: 'text' }>> = {},
): DrawOp => ({ op: 'text', x, y, text: value, size, color: INK, ...more })

/** The paper's turn that shows this area largest, and where it then goes. */
function fit(bounds: PlanFloor['bounds'], paper: PlanPaper, foot = FOOT) {
  const options = (['portrait', 'landscape'] as const).map((orientation) => {
    const { width, height } = planPaperSize(paper, orientation)
    const box = { x: MARGIN, y: MARGIN + HEAD, w: width - 2 * MARGIN, h: height - 2 * MARGIN - HEAD - foot }
    // Room for the exits' arrows outside the walls.
    const needed = Math.max((bounds.w + 6) / box.w, (bounds.h + 6) / box.h) / metresPerPoint(1)
    // A round scale, never finer than 1:100.
    const scale = Math.max(100, Math.ceil(needed / 25) * 25)
    return { width, height, box, scale }
  })
  const best = options[0].scale <= options[1].scale ? options[0] : options[1]
  const perMetre = 1 / metresPerPoint(best.scale)
  const dx = best.box.x + best.box.w / 2 - (bounds.x + bounds.w / 2) * perMetre
  const dy = best.box.y + best.box.h / 2 - (bounds.y + bounds.h / 2) * perMetre
  return { ...best, foot, perMetre, at: ([x, y]: Point): Point => [x * perMetre + dx, y * perMetre + dy] }
}

export type Key = { label: string; draw: (x: number, y: number) => DrawOp[] }
/** Where each key goes under the line at `top`, in rows beside the scale. */
function legend(keys: readonly Key[], width: number, scale: number, top = 0) {
  const barX = width - MARGIN - 48 - scaleBar(scale, 130).widthPt
  let [x, y] = [MARGIN, top + 14]
  return keys.map((key) => {
    const wide = 18 + textWidth(key.label, 8) + 14
    if (x + wide > barX - 12 && x > MARGIN) [x, y] = [MARGIN, y + 13]
    const spot = { key, x, y }
    x += wide
    return spot
  })
}
/** As `fit`, with a foot tall enough for the legend: it holds three rows and grows for more. */
export function fitWith(keys: readonly Key[], bounds: PlanFloor['bounds'], paper: PlanPaper) {
  let view = fit(bounds, paper)
  for (;;) {
    const last = legend(keys, view.width, view.scale).at(-1)?.y ?? 0
    const foot = Math.max(FOOT, FOOT + last - 40)
    // Only ever taller, so it settles.
    if (foot <= view.foot) return view
    view = fit(bounds, paper, foot)
  }
}
export const swatch =
  (fill: string, stroke = LINE) =>
  (x: number, y: number): DrawOp[] => [
    { op: 'rect', x, y: y - 4, w: 12, h: 8, fill, stroke: { color: stroke, width: 0.5 } },
  ]

/** The title, the legend, the scale and north, and what this map is not. */
export function surround(
  { width, height, scale, foot }: { width: number; height: number; scale: number; foot: number },
  {
    title,
    subtitle,
    north,
    keys,
    notice = PLAN_NOTICE,
  }: { title: string; subtitle: string; north: number; keys: Key[]; notice?: string },
  { date, page, pages }: PageOptions,
): DrawOp[] {
  const right = width - MARGIN
  const top = height - MARGIN - foot + 10
  const ops: DrawOp[] = [
    text(MARGIN, MARGIN + 14, title, 18, { style: 'bold' }),
    text(MARGIN, MARGIN + 29, subtitle, 10),
    text(right, MARGIN + 14, date, 10, { align: 'right' }),
    ...(pages ? [text(right, MARGIN + 29, 'Page ' + page + ' of ' + pages, 10, { align: 'right' })] : []),
    {
      op: 'path',
      parts: [
        [
          [MARGIN, top],
          [right, top],
        ],
      ],
      closed: false,
      stroke: { color: LINE, width: 0.5 },
    },
  ]
  const bar = scaleBar(scale, 130)
  const barX = right - 48 - bar.widthPt
  const far = bar.segmentM >= 1000
  for (const { key, x, y } of legend(keys, width, scale, top))
    ops.push(...key.draw(x, y), text(x + 16, y, key.label, 8, { baseline: 'middle' }))
  for (let i = 0; i <= bar.rightSegments; i++)
    ops.push({
      op: 'rect',
      x: barX + i * bar.segmentPt,
      y: top + 22,
      w: bar.segmentPt,
      h: 4,
      fill: i % 2 ? '#ffffff' : INK,
      stroke: { color: INK, width: 0.5 },
    })
  for (const step of [0, Math.ceil((bar.rightSegments + 1) / 2), bar.rightSegments + 1])
    ops.push(
      text(
        barX + step * bar.segmentPt,
        top + 18,
        (step * bar.segmentM) / (far ? 1000 : 1) + (step ? (far ? ' km' : ' m') : ''),
        7,
        { align: 'center' },
      ),
    )
  ops.push(text(barX + bar.widthPt / 2, top + 36, formatScale(scale), 7, { align: 'center' }))
  const [cx, cy] = [right - 18, top + 26]
  const a = (north * Math.PI) / 180
  const spin = (px: number, py: number): Point => [
    cx + px * Math.cos(a) - py * Math.sin(a),
    cy + px * Math.sin(a) + py * Math.cos(a),
  ]
  ops.push(
    { op: 'path', parts: [[spin(0, -12), spin(5, 8), spin(0, 4)]], closed: true, fill: INK },
    {
      op: 'path',
      parts: [[spin(0, -12), spin(-5, 8), spin(0, 4)]],
      closed: true,
      fill: '#ffffff',
      stroke: { color: INK, width: 0.6 },
    },
    text(...spin(0, -17), 'N', 8, { align: 'center', baseline: 'middle', style: 'bold' }),
  )
  wrapText(notice, 8, right - MARGIN, 'bold').forEach((line, i) =>
    ops.push(text(MARGIN, height - MARGIN - 11 + i * 10, line, 8, { style: 'bold' })),
  )
  return ops
}

export const area = (rings: Point[][], fill: string | undefined, stroke?: string, width = 0.35): DrawOp => ({
  op: 'path',
  parts: rings,
  closed: true,
  fill,
  stroke: stroke ? { color: stroke, width, join: 'round' } : undefined,
})
function liftOps(x: number, y: number, size: number): DrawOp[] {
  const half = size / 2
  const arrow = (dx: number, way: number): Point[] => [
    [x + dx - half * 0.35, y + way * half * 0.35],
    [x + dx + half * 0.35, y + way * half * 0.35],
    [x + dx, y - way * half * 0.5],
  ]
  return [
    { op: 'rect', x: x - half, y: y - half, w: size, h: size, fill: '#ffffff', stroke: { color: INK, width: 0.8 } },
    { op: 'path', parts: [arrow(-half * 0.45, 1), arrow(half * 0.45, -1)], closed: true, fill: INK },
  ]
}
/** An arrow through a door. */
export function exitOps([x, y]: Point, angle: number, size: number): DrawOp[] {
  const at = (px: number, py: number): Point => [
    x + size * (px * Math.cos(angle) - py * Math.sin(angle)),
    y + size * (px * Math.sin(angle) + py * Math.cos(angle)),
  ]
  return [
    {
      op: 'path',
      parts: [
        [at(-0.5, -0.22), at(0.1, -0.22), at(0.1, -0.5), at(0.75, 0), at(0.1, 0.5), at(0.1, 0.22), at(-0.5, 0.22)],
      ],
      closed: true,
      fill: EXIT,
      stroke: { color: '#ffffff', width: 0.8, join: 'round' },
    },
  ]
}
export function symbolOps(
  { icon, outline, colour = INK, number }: Pick<PlanSymbol, 'icon' | 'outline' | 'colour' | 'number'>,
  x: number,
  y: number,
  size: number,
): DrawOp[] {
  if (number)
    return [
      { op: 'circle', x, y, r: size / 2, fill: colour, stroke: { color: '#ffffff', width: 0.8 } },
      text(x, y, number, size * 0.62, { align: 'center', baseline: 'middle', style: 'bold', color: '#ffffff' }),
    ]
  if (outline) {
    const scale = (size * 0.66) / 24
    return [
      { op: 'circle', x, y, r: size / 2, fill: colour, stroke: { color: '#ffffff', width: 0.8 } },
      {
        op: 'path',
        parts: outline.map((line) => line.map(([px, py]): Point => [x + (px - 12) * scale, y + (py - 12) * scale])),
        closed: false,
        stroke: { color: '#ffffff', width: 2 * scale, cap: 'round', join: 'round' },
      },
    ]
  }
  const mark = icon in ICONS ? iconOps(icon as IconId, x, y, size * 0.7, 0, { primary: INK, secondary: '#ffffff' }) : []
  return [
    { op: 'circle', x, y, r: size / 2, fill: '#ffffff', stroke: { color: INK, width: 0.8 } },
    ...(mark.length
      ? mark
      : [text(x, y, icon.slice(0, 2), size * 0.55, { align: 'center', baseline: 'middle', style: 'bold' })]),
  ]
}

/** How far a point is from its room's walls: left, right, up and down. */
function clearance(rings: readonly Point[][], [x, y]: Point) {
  const found = [Infinity, Infinity, Infinity, Infinity]
  for (const ring of rings)
    ring.forEach(([bx, by], i) => {
      const [ax, ay] = ring.at(i - 1)!
      if (ay > y !== by > y) {
        const d = ax + ((y - ay) * (bx - ax)) / (by - ay) - x
        const side = d < 0 ? 0 : 1
        found[side] = Math.min(found[side], Math.abs(d))
      }
      if (ax > x !== bx > x) {
        const d = ay + ((x - ax) * (by - ay)) / (bx - ax) - y
        const side = d < 0 ? 2 : 3
        found[side] = Math.min(found[side], Math.abs(d))
      }
    })
  return found
}

const LARGEST = 7
/** Smaller than this it cannot be read on paper. The file can still be zoomed. */
const READABLE = 3.6
const SMALLEST = 2.4
const LEADING = 1.12
/** Where something is drawn: its corner and size, or its corners when it is turned. */
type Placed = { x: number; y: number; w: number; h: number; corners?: Point[] }
const cornersOf = ({ x, y, w, h, corners }: Placed) => corners ?? rectRing(x, y, w, h)
function overlap(a: Placed, b: Placed) {
  if (!boxesMeet(a, b)) return false
  if (!a.corners && !b.corners) return true
  // Apart when a line along a side of either has them on opposite sides.
  const [p, q] = [cornersOf(a), cornersOf(b)]
  return [p, q].every((ring) =>
    [0, 1].every((i) => {
      const [dx, dy] = [ring[i + 1][0] - ring[i][0], ring[i + 1][1] - ring[i][1]]
      const [us, vs] = [p, q].map((corners) => corners.map(([x, y]) => x * dx + y * dy))
      return Math.min(...us) < Math.max(...vs) && Math.min(...vs) < Math.max(...us)
    }),
  )
}

const turned = ([x, y]: Point, [cx, cy]: Point, cos: number, sin: number): Point => [
  cx + (x - cx) * cos - (y - cy) * sin,
  cy + (x - cx) * sin + (y - cy) * cos,
]
/** The slope of a room's longest wall, in radians and never upside down. */
function longest(rings: readonly Point[][]) {
  let [most, angle] = [0, 0]
  for (const ring of rings)
    ring.forEach(([bx, by], i) => {
      const [ax, ay] = ring.at(i - 1)!
      const length = Math.hypot(bx - ax, by - ay)
      if (length > most) [most, angle] = [length, Math.atan((by - ay) / (bx - ax || 1e-9))]
    })
  return angle
}

/**
 * A label as large as its room holds: the name and the number, or the number, or its last part. It is
 * level where that is about as large, and otherwise runs along the room.
 */
function fitRoom(lines: string[], rings: Point[][], spot: Point): { ops: DrawOp[]; box: Placed } | undefined {
  const along = longest(rings)
  const across = along > 0 ? along - Math.PI / 2 : along + Math.PI / 2
  const ways = [0, along, across].flatMap((angle) => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const level = rings.map((ring) => ring.map((p) => turned(p, spot, cos, -sin)))
    const [left, right, up, down] = clearance(level, spot)
    if (![left, right, up, down].every(Number.isFinite)) return []
    const centre: Point = [spot[0] + (right - left) / 2, spot[1] + (down - up) / 2]
    return [{ angle, cos, sin, level, centre, w: left + right, h: up + down }]
  })
  const number = lines.at(-1)!
  const short = /^\d\d-(.+)/.exec(number)?.[1]
  const choices: [string[], number][] = [
    ...(lines.length > 1
      ? [[[...wrapText(lines.slice(0, -1).join(' '), 1, 9), number], READABLE] as [string[], number]]
      : []),
    [[number], short ? READABLE : SMALLEST],
    ...(short ? [[[short], SMALLEST] as [string[], number]] : []),
  ]
  for (const [rows, least] of choices) {
    const wide = Math.max(...rows.map((row) => textWidth(row, 1)))
    const tall = rows.length * LEADING
    const sized = ways.map((way) => {
      let size = Math.min(LARGEST, way.w / wide, way.h / tall)
      for (; size >= least; size *= 0.92) {
        // A little air, so that no letter touches a wall.
        const [w, h] = [wide * size + 1, tall * size + 0.6]
        const box = { x: way.centre[0] - w / 2, y: way.centre[1] - h / 2, w, h }
        if (!way.level.some((ring) => ring.some((p, i) => segmentMeetsBox(ring.at(i - 1)!, p, box)))) break
      }
      return { ...way, size: size >= least ? size : 0 }
    })
    const largest = Math.max(0, ...sized.map((way) => way.size))
    const way = largest && sized.find(({ size }) => size > largest * 0.75)
    if (!way) continue
    const { size, cos, sin, centre } = way
    const [x, y] = turned(centre, spot, cos, sin)
    const [w, h] = [wide * size, tall * size]
    const corners = rectRing(x - w / 2, y - h / 2, w, h).map((p) => turned(p, [x, y], cos, sin))
    const [bw, bh] = [w * cos + h * Math.abs(sin), w * Math.abs(sin) + h * cos]
    return {
      ops: rows.map((row, i) => {
        // From its own first letter: the PDF centres a turned line as if it were level.
        const from = -textWidth(row, size) / 2
        const down = ((i - (rows.length - 1) / 2) * LEADING + 0.358) * size
        return text(x + from * cos - down * sin, y + from * sin + down * cos, row, size, {
          angle: way.angle ? (-way.angle * 180) / Math.PI : undefined,
        })
      }),
      box: { x: x - bw / 2, y: y - bh / 2, w: bw, h: bh, corners },
    }
  }
  return undefined
}

/** Each kind of symbol once. */
export const symbolKeys = (symbols: readonly PlanSymbol[]): Key[] =>
  [...new Map(symbols.map((symbol) => [symbol.kind, symbol])).values()].map((symbol) => ({
    label: symbol.label,
    draw: (x, y) => symbolOps({ ...symbol, number: undefined }, x + 6, y, 10),
  }))

export function floorPage(plan: PlanFloor, options: PageOptions & { symbols?: readonly PlanSymbol[] }): PlanPage {
  const symbols = (options.symbols ?? []).filter((symbol) => symbol.floor === plan.storey)
  const keys: Key[] = [
    { label: 'Room', draw: swatch('#ffffff') },
    { label: 'Walkway or open area', draw: swatch(WALKWAY) },
    { label: 'Wall', draw: swatch(WALL, WALL) },
    {
      label: 'Door',
      draw: (x, y) => [
        area(
          [
            [
              [x, y - 1.5],
              [x + 12, y - 1.5],
              [x + 12, y + 1.5],
              [x, y + 1.5],
            ],
          ],
          WALL,
        ),
        area(
          [
            [
              [x + 3, y - 1.5],
              [x + 9, y - 1.5],
              [x + 9, y + 1.5],
              [x + 3, y + 1.5],
            ],
          ],
          '#ffffff',
          INK,
          0.5,
        ),
      ],
    },
    {
      label: 'Stairs',
      draw: (x, y) => [
        ...swatch(STAIRS)(x, y),
        {
          op: 'path',
          parts: [3, 6, 9].map((dx): Point[] => [
            [x + dx, y - 4],
            [x + dx, y + 4],
          ]),
          closed: false,
          stroke: { color: INK, width: 0.5 },
        },
      ],
    },
    ...(plan.lifts.length ? [{ label: 'Lift', draw: (x: number, y: number) => liftOps(x + 6, y, 9) }] : []),
    ...(plan.exits.length
      ? [{ label: 'Entrance and exit', draw: (x: number, y: number) => exitOps([x + 5, y], 0, 10) }]
      : []),
    ...symbolKeys(symbols),
  ]
  const view = fitWith(keys, plan.bounds, options.paper)
  const { at, perMetre } = view
  const paper = (areas: Point[][][]) => areas.map((rings) => rings.map((ring) => ring.map(at)))
  const venue = venueOf(plan.storey)
  const placed: Placed[] = []
  const free = (box: Placed) => !placed.some((other) => overlap(box, other))

  const marks: DrawOp[] = []
  const place = (x: number, y: number, size: number, ops: DrawOp[]) => {
    marks.push(...ops)
    placed.push({ x: x - size / 2, y: y - size / 2, w: size, h: size })
  }
  const liftSize = Math.min(11, Math.max(6, 2.2 * perMetre))
  for (const [x, y] of plan.lifts.map(at)) place(x, y, liftSize, liftOps(x, y, liftSize))
  for (const points of plan.exits) {
    const [from, to] = [points.at(-2) ?? points[0], points.at(-1)!].map(at)
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0])
    place(...to, 12, exitOps(to, angle, 12))
    // The word goes on the outside of the arrow.
    const [x, y] = [to[0] + Math.cos(angle) * 21, to[1] + Math.sin(angle) * 14]
    place(x, y, 10, [
      text(x, y, 'EXIT', 7, {
        align: 'center',
        baseline: 'middle',
        style: 'bold',
        color: EXIT,
        halo: { color: '#ffffff', width: 1.6 },
      }),
    ])
  }
  /** Words beside a symbol, over something else if they must be. */
  const label = (caption: readonly string[], [x, y]: Point, colour = INK) => {
    const size = 5.5
    const [w, h] = [Math.max(...caption.map((row) => textWidth(row, size, 'bold'))), caption.length * size * LEADING]
    const spots: Point[] = [
      [x + 7 + w / 2, y],
      [x - 7 - w / 2, y],
      [x, y + 7 + h / 2],
      [x, y - 7 - h / 2],
    ]
    const box = ([cx, cy]: Point) => ({ x: cx - w / 2, y: cy - h / 2, w, h })
    const [cx, cy] = spots.find((spot) => free(box(spot))) ?? spots[0]
    placed.push(box([cx, cy]))
    caption.forEach((row, i) =>
      marks.push(
        text(cx, cy + (i - (caption.length - 1) / 2) * size * LEADING, row, size, {
          align: 'center',
          baseline: 'middle',
          style: 'bold',
          color: colour,
          halo: { color: '#ffffff', width: 1.6 },
        }),
      ),
    )
  }
  // Smaller where the floor is. One that would cover another goes beside it, with a line to its place.
  const symbolSize = Math.min(11, Math.max(8.5, 5 * perMetre))
  const pins: DrawOp[] = []
  // What has words beside it chooses first.
  for (const symbol of [...symbols].sort((a, b) => Number(!!b.caption) - Number(!!a.caption))) {
    const [x, y] = at(symbol.position)
    const reach = symbolSize + 1
    const spots = [0, 1, 1.5, 2, 2.5, 3, 4, 5].flatMap((far) =>
      Array.from({ length: far ? 16 : 1 }, (_, i): Point => {
        const angle = (i / 8) * Math.PI
        return [x + far * reach * Math.cos(angle), y + far * reach * Math.sin(angle)]
      }),
    )
    const [cx, cy] = spots.find(([px, py]) => free({ x: px - reach / 2, y: py - reach / 2, w: reach, h: reach })) ?? [
      x,
      y,
    ]
    if (cx !== x || cy !== y) {
      const color = symbol.colour ?? INK
      pins.push(
        {
          op: 'path',
          parts: [
            [
              [x, y],
              [cx, cy],
            ],
          ],
          closed: false,
          stroke: { color, width: 0.6 },
        },
        { op: 'circle', x, y, r: 1.2, fill: color },
      )
    }
    place(cx, cy, symbolSize, symbolOps(symbol, cx, cy, symbolSize))
    if (symbol.caption) label(symbol.caption, [cx, cy], symbol.colour)
  }
  marks.unshift(...pins)

  const rooms = new Map(plan.rooms.map((room) => [room.id, room.rings]))
  const words: DrawOp[] = []
  // Names over open floor go last, where nothing else is.
  const open: { lines: string[]; at: Point }[] = []
  for (const { id, lines, at: spot } of plan.labels) {
    if (!lines.length) continue
    const rings = rooms.get(id)?.map((ring) => ring.map(at))
    if (!rings || !clearance(rings, at(spot)).every(Number.isFinite)) {
      open.push({ lines, at: at(spot) })
      continue
    }
    const label = fitRoom(lines, rings, at(spot))
    if (!label || !free(label.box)) continue
    words.push(...label.ops)
    placed.push(label.box)
  }
  for (const {
    lines,
    at: [x, y],
  } of open) {
    const size = 4.5
    const wide = Math.max(...lines.map((line) => textWidth(line, size)))
    const box = { x: x - wide / 2, y: y - (lines.length * size) / 2, w: wide, h: lines.length * size * LEADING }
    if (!free(box)) continue
    placed.push(box)
    lines.forEach((line, i) =>
      words.push(
        text(x, y + (i - (lines.length - 1) / 2) * size * LEADING, line, size, {
          align: 'center',
          baseline: 'middle',
          halo: { color: '#ffffff', width: 1.2 },
        }),
      ),
    )
  }

  const title = storeyName(plan.storey)
  const group = (id: string, ops: DrawOp[]): DrawOp[] =>
    ops.length ? [{ op: 'group', id, label: id, layer: true }, ...ops, { op: 'endGroup' }] : []
  return {
    width: view.width,
    height: view.height,
    title: (venue === 'main' ? '' : venueNames[venue] + ', ') + title,
    ops: [
      { op: 'rect', x: 0, y: 0, w: view.width, h: view.height, fill: '#ffffff' },
      ...group(
        'Walkways',
        paper(plan.walkways).map((rings) => area(rings, WALKWAY)),
      ),
      ...group(
        'Rooms',
        plan.rooms.map(({ rings }) =>
          area(
            rings.map((ring) => ring.map(at)),
            '#ffffff',
            LINE,
            0.25,
          ),
        ),
      ),
      ...group('Stairs', [
        ...paper(plan.stairs).map((rings) => area(rings, STAIRS)),
        ...paper(plan.treads).map((rings) => area(rings, '#ffffff', INK, 0.3)),
      ]),
      ...group(
        'Walls',
        paper(plan.walls).map((rings) => area(rings, WALL, WALL, 0.2)),
      ),
      ...group(
        'Doors',
        paper(plan.doors).map((rings) => area(rings, '#ffffff', INK, 0.25)),
      ),
      ...group('Names', words),
      ...group('Symbols', marks),
      ...surround(
        view,
        {
          title,
          subtitle: CAMPUS + (venue === 'main' ? '' : ', ' + venueNames[venue].replace(' · ', ' ')),
          north: plan.north,
          keys,
        },
        options,
      ),
    ],
  }
}

export interface Site {
  /** East and south of any one point, in metres. */
  buildings: { rings: Point[][]; name?: string }[]
  /** A building's number, and its name under it. */
  names: { text: string; note?: string; at: Point }[]
  paths: Point[][]
  roads: Point[][]
  exits: { name: string; at: Point }[]
  /** What is outdoors, at the same metres. */
  symbols?: readonly PlanSymbol[]
}

/** The campus from above: what is where, and where to go in. North is up. */
export function sitePage(site: Site, options: PageOptions): PlanPage {
  const corners = [...site.buildings.flatMap((b) => b.rings.flat()), ...site.exits.map((e) => e.at)]
  const [xs, ys] = [corners.map((p) => p[0]), corners.map((p) => p[1])]
  const [x, y] = [Math.min(...xs) - 25, Math.min(...ys) - 25]
  const bounds = { x, y, w: Math.max(...xs) + 25 - x, h: Math.max(...ys) + 25 - y }
  // Only what this page reaches.
  const symbols = (site.symbols ?? []).filter(
    ({ position: [px, py] }) => px > x && px < x + bounds.w && py > y && py < y + bounds.h,
  )
  const door = (cx: number, cy: number): DrawOp => ({
    op: 'circle',
    x: cx,
    y: cy,
    r: 3,
    fill: EXIT,
    stroke: { color: '#ffffff', width: 0.8 },
  })
  const keys: Key[] = [
    { label: 'Building', draw: swatch('#dcdcdc', WALL) },
    { label: 'Road', draw: (kx, ky) => [{ op: 'rect', x: kx, y: ky - 2, w: 12, h: 4, fill: '#c4c4c4' }] },
    {
      label: 'Path',
      draw: (kx, ky) => [
        {
          op: 'path',
          parts: [
            [
              [kx, ky],
              [kx + 12, ky],
            ],
          ],
          closed: false,
          stroke: { color: '#7a7a7a', width: 0.8, dash: [2, 1.6] },
        },
      ],
    },
    { label: 'Entrance, with its room and floor', draw: (kx, ky) => [door(kx + 6, ky)] },
    ...symbolKeys(symbols),
  ]
  const view = fitWith(keys, bounds, options.paper)
  const { at, box } = view
  const line = (lines: Point[][], color: string, width: number, dash?: number[]): DrawOp => ({
    op: 'path',
    parts: lines.map((l) => l.map(at)),
    closed: false,
    stroke: { color, width, dash, cap: 'round', join: 'round' },
  })
  const placed: Placed[] = []
  const words: DrawOp[] = []
  const label = (value: string, x: number, y: number, size: number, style: SheetFontStyle, color: string) =>
    text(x, y, value, size, {
      align: 'center',
      baseline: 'middle',
      style,
      color,
      halo: { color: '#ffffff', width: 1.6 },
    })
  function write(
    value: string,
    [px, py]: Point,
    size: number,
    style: SheetFontStyle,
    color: string,
    beside = false,
  ): Point | undefined {
    const w = textWidth(value, size, style)
    const spots: Point[] = beside
      ? [
          [px + 6 + w / 2, py],
          [px - 6 - w / 2, py],
          [px, py - 8],
          [px, py + 8],
        ]
      : // As near its place as there is room.
        [0, 9, 18, 27].flatMap((away): Point[] =>
          away
            ? [
                [px, py - away],
                [px, py + away],
                [px - away, py],
                [px + away, py],
              ]
            : [[px, py]],
        )
    for (const [cx, cy] of spots) {
      const area = { x: cx - w / 2, y: cy - size / 2, w, h: size }
      const inside = area.x > box.x && area.x + w < box.x + box.w && area.y > box.y && area.y + size < box.y + box.h
      if (!inside || placed.some((other) => boxesMeet(area, other))) continue
      placed.push(area)
      words.push(label(value, cx, cy, size, style, color))
      return [cx, cy]
    }
  }
  const doors = site.exits.map(({ name, at: spot }) => ({ name, at: at(spot) }))
  for (const {
    at: [cx, cy],
  } of doors)
    placed.push({ x: cx - 3.5, y: cy - 3.5, w: 7, h: 7 })
  const signs = symbols.flatMap((symbol) => {
    let [cx, cy] = at(symbol.position)
    // Beside a door, so that both show.
    const near = doors.find(({ at: [dx, dy] }) => Math.hypot(cx - dx, cy - dy) < 9)
    if (near) {
      const [dx, dy] = near.at
      const away = Math.atan2(cy - dy, cx - dx)
      ;[cx, cy] = [dx + 9 * Math.cos(away), dy + 9 * Math.sin(away)]
    }
    placed.push({ x: cx - 5.5, y: cy - 5.5, w: 11, h: 11 })
    return symbolOps(symbol, cx, cy, 11)
  })
  for (const { text: value, note, at: spot } of site.names) {
    const put = write(value, at(spot), 10, 'bold', INK)
    if (!note || !put) continue
    // All of its name, under the number or over it, or none.
    const rows = wrapText(note, 5.5, 62)
    const [w, h] = [Math.max(...rows.map((row) => textWidth(row, 5.5, 'normal'))), rows.length * 6]
    const top = [put[1] + 6, put[1] - 6 - h].find(
      (y) => !placed.some((other) => boxesMeet({ x: put[0] - w / 2, y: y + 0.5, w, h: h - 1 }, other)),
    )
    if (top === undefined) continue
    placed.push({ x: put[0] - w / 2, y: top, w, h })
    rows.forEach((row, i) => words.push(label(row, put[0], top + 3 + i * 6, 5.5, 'normal', INK)))
  }
  for (const { name, at: spot } of doors) write(name, spot, 6, 'normal', EXIT, true)
  const frame: Point[] = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.h],
    [box.x, box.y + box.h],
  ]
  return {
    width: view.width,
    height: view.height,
    title: 'Campus',
    ops: [
      { op: 'rect', x: 0, y: 0, w: view.width, h: view.height, fill: '#ffffff' },
      { op: 'clip', parts: [frame] },
      line(site.roads, '#c4c4c4', 4),
      line(site.paths, '#7a7a7a', 0.7, [2, 1.6]),
      ...site.buildings.map(({ rings }) =>
        area(
          rings.map((ring) => ring.map(at)),
          '#dcdcdc',
          WALL,
          0.8,
        ),
      ),
      ...doors.map((d) => door(...d.at)),
      ...signs,
      ...words,
      { op: 'restore' },
      ...surround(
        view,
        {
          title: 'Campus',
          subtitle: CAMPUS,
          north: 0,
          keys,
        },
        options,
      ),
    ],
  }
}

/** Every floor, the lowest first, each building in turn. */
export const planOrder = (storeys: readonly DisplayStorey[]) => {
  const order: Venue[] = ['main', '14', '11']
  const at = (storey: DisplayStorey) =>
    order.indexOf(venueOf(storey)) * 100 + (storey === 'B' ? 0 : Number(storey.split('-').at(-1)))
  return [...storeys].sort((a, b) => at(a) - at(b))
}
