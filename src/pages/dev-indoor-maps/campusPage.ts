/**
 * The campus in colour on one page, laid out as UNBC prints it: north to the right, each building in its own
 * colour with its number, the stalls of every lot. One place can be pointed out with a box and an arrow. No DOM.
 */
import { type DrawOp, type Point } from '@/lib/mapSheet/drawOps'
import { textWidth } from '@/lib/mapSheet/textMetrics'
import type { CampusSite } from './campusSite'
import {
  area,
  CAMPUS,
  exitOps,
  fitWith,
  surround,
  symbolKeys,
  symbolOps,
  text,
  type Key,
  type PageOptions,
  type PlanPage,
  type PlanSymbol,
} from './floorPlan'

/** Close to the colours on UNBC's own map. */
export const buildingColours: Record<string, string> = {
  '02': '#80644e',
  '03': '#5f7431',
  '04': '#c29515',
  '05': '#a34527',
  '06': '#837c78',
  '07': '#d3d1cb',
  '08': '#ab4b57',
  '09': '#b4c23e',
  '10': '#35302f',
  '11': '#353f1e',
  '12': '#d3d3cb',
  '14': '#4f968b',
  '16': '#0f4a53',
  '17': '#65384a',
  '18': '#65384a',
  '19': '#87aeaa',
  '20': '#891b40',
}
export const buildingNames: Record<string, string> = {
  '02': 'Power Plant',
  '03': 'Charles J. McCaffray Hall',
  '04': 'Research Laboratory',
  '05': 'Geoffrey R. Weller Library',
  '06': 'Conference Centre and Student Centre',
  '07': 'Agora',
  '08': 'Teaching Laboratory',
  '09': 'Dr. Donald Rix Northern Health Sciences Centre',
  '10': 'Teaching and Learning Centre',
  '11': 'Enhanced Forestry Laboratory',
  '12': 'Maintenance Building',
  '14': 'Charles Jago Northern Sport Centre',
  '16': 'Childcare Centre',
  '17': 'Residence 1 (Neyoh)',
  '18': 'Residence 2 (Keyoh)',
  '19': 'Bioenergy Plant',
  '20': 'Facilities Management Building',
}
const POINTER = '#8b3f97'
const KERB = '#8b8f8d'
const STALL = '#a9adab'
const TREES = '#c6cbc8'
const ROAD = '#5f6462'
const INK = '#1d1d1f'
/** What UNBC's map shows, in metres north and east. */
const FRAME = { x: -718, y: -388, w: 1104, h: 676 }
export const SITE_NOTICE =
  'A map from PGMaps, drawn after UNBC’s campus and parking maps. It is not an official UNBC map.'

/** A place that can be pointed out, and the ground it covers in metres east and north. */
export interface CampusTarget {
  id: string
  name: string
  group: 'Parking' | 'Buildings'
  points: Point[]
}
export const campusTargets = (site: CampusSite): CampusTarget[] => [
  ...site.lots.map(({ id, name, area: ring, lines }) => ({
    id: 'lot-' + id,
    name,
    group: 'Parking' as const,
    points: [...ring, ...lines.flat()],
  })),
  ...site.buildings
    .map(({ id, parts }) => ({
      id: 'building-' + id,
      name:
        buildingNames[id] +
        (site.labels.some((l) => l.tone === 'number' && l.rows[0] === String(+id)) ? ', ' + +id : ''),
      group: 'Buildings' as const,
      points: parts.flatMap(([outline]) => outline),
    }))
    .sort((a, b) => a.name.localeCompare(b.name)),
]

/** A way in, in metres east and north, and a point on the way in from it. */
export interface CampusEntrance {
  at: Point
  inside: Point
}

/** The page has these in full. */
export const drawnAlready = new Set(['parking-lot', 'campus-building', 'path'])

/** North to the right: east goes down the page. */
const turn = ([east, north]: Point): Point => [north, east]
const boundsOf = (points: readonly Point[]) => {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** A row of words on the page: its middle, its turn, half its width and its size. */
export interface WrittenRow {
  x: number
  y: number
  /** Counter-clockwise, in radians. */
  a: number
  half: number
  points: number
}
/** An arrow in from outside, with its point at the door. It starts at the door where words are in the way. */
export function entranceArrow([x, y]: Point, [ix, iy]: Point, long: number, written: readonly WrittenRow[]): DrawOp[] {
  const angle = Math.atan2(iy - y, ix - x)
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)]
  const arrow = (ahead: number): Point => [x + ahead * long * dx, y + ahead * long * dy]
  const clear = ([cx, cy]: Point) =>
    written.every(({ x: wx, y: wy, a, half, points }) =>
      [-0.5, 0, 0.5].every((along) => {
        const [px, py] = [cx + along * long * dx - wx, cy + along * long * dy - wy]
        const [u, v] = [px * Math.cos(a) - py * Math.sin(a), px * Math.sin(a) + py * Math.cos(a)]
        return Math.abs(u) > half + 0.3 * long || Math.abs(v) > points * 0.4 + 0.3 * long
      }),
    )
  const [outside, within] = [arrow(-0.75), arrow(0.5)]
  return exitOps(clear(outside) || !clear(within) ? outside : within, angle, long)
}

export function campusPage(
  site: CampusSite,
  options: PageOptions & {
    target?: CampusTarget
    symbols?: readonly PlanSymbol[]
    entrances?: readonly CampusEntrance[]
  },
): PlanPage {
  const { target, symbols = [], entrances = [] } = options
  const placed = symbols.filter(({ kind, position: [east, north] }) => {
    if (drawnAlready.has(kind)) return false
    const [x, y] = turn([east, north])
    return x > FRAME.x && x < FRAME.x + FRAME.w && y > FRAME.y && y < FRAME.y + FRAME.h
  })
  // Muster points last, so that no other symbol covers a number.
  placed.sort((a, b) => Number(!!a.number) - Number(!!b.number))
  const keys: Key[] = [
    ...(entrances.length ? [{ label: 'Entrance', draw: (x: number, y: number) => exitOps([x + 5, y], 0, 10) }] : []),
    ...symbolKeys(placed),
  ]
  const view = fitWith(keys, FRAME, options.paper)
  const { box } = view
  // Sizes that suit the drawing on letter paper, larger where it is.
  const size = view.perMetre / 0.63
  const at = (point: Point) => view.at(turn(point))
  const lines = (parts: readonly Point[][], color: string, width: number): DrawOp => ({
    op: 'path',
    parts: parts.map((part) => part.map(at)),
    closed: false,
    stroke: { color, width: width * size, cap: 'round', join: 'round' },
  })
  const sizes = { number: 19, name: 7 } as Partial<Record<CampusSite['labels'][number]['tone'], number>>
  /** The middle of each row of a label. */
  const rowsOf = ({ rows, at: spot, angle, tone }: CampusSite['labels'][number]) => {
    const [x, y] = at(spot)
    const points = (sizes[tone] ?? 6.2) * size
    const a = tone === 'number' ? 0 : (angle * Math.PI) / 180
    return rows.map((row, i) => {
      const down = (i - (rows.length - 1) / 2) * points * 1.1
      return { row, x: x + down * Math.sin(a), y: y + down * Math.cos(a), a, points }
    })
  }
  const label = (words: CampusSite['labels'][number]): DrawOp[] => {
    const { tone, angle } = words
    if (tone === 'number') {
      const [{ row, x, y, points }] = rowsOf(words)
      const color = +row === 7 ? INK : '#ffffff'
      return [text(x, y, row, points, { align: 'center', baseline: 'middle', style: 'bold', color })]
    }
    return rowsOf(words).map(({ row, x, y, points }) =>
      text(x, y, row, points, {
        align: 'center',
        baseline: 'middle',
        style: tone === 'name' ? 'bold' : 'normal',
        color: tone === 'name' ? INK : ROAD,
        angle,
        halo: { color: '#ffffff', width: 1.6 * size },
      }),
    )
  }
  const written = entrances.length
    ? site.labels.flatMap((words) =>
        rowsOf(words).map((row) => ({
          ...row,
          half: textWidth(row.row, row.points, words.tone === 'road' ? 'normal' : 'bold') / 2,
        })),
      )
    : []
  const entrance = (door: CampusEntrance) => entranceArrow(at(door.at), at(door.inside), 7.5 * size, written)
  const frame: Point[] = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.h],
    [box.x, box.y + box.h],
  ]
  return {
    width: view.width,
    height: view.height,
    title: target ? 'Campus map, ' + target.name : 'Campus map',
    ops: [
      { op: 'rect', x: 0, y: 0, w: view.width, h: view.height, fill: '#ffffff' },
      { op: 'clip', parts: [frame] },
      lines(site.woods, TREES, 0.5),
      lines(site.edges, KERB, 0.5),
      ...site.lots.map((lot) => lines(lot.lines, STALL, 0.35)),
      ...site.arrows.map((arrow) => area([arrow.map(at)], KERB)),
      ...site.buildings.flatMap(({ id, parts }) =>
        parts.map((rings) =>
          area(
            rings.map((ring) => ring.map(at)),
            buildingColours[id] ?? '#d3d1cb',
            '#3c3c3c',
            0.5 * size,
          ),
        ),
      ),
      ...entrances.flatMap(entrance),
      ...site.labels.flatMap(label),
      ...placed.flatMap((symbol) => {
        const [x, y] = at(symbol.position as Point)
        return symbolOps(symbol, x, y, 11 * size)
      }),
      ...(target ? pointer(target, at, box, size) : []),
      { op: 'restore' },
      ...surround(
        view,
        { title: target?.name ?? 'Campus map', subtitle: CAMPUS, north: 90, keys, notice: SITE_NOTICE },
        options,
      ),
    ],
  }
}

/** A box round the place and an arrow to it from the side with the most room. */
export function pointer(
  { points }: CampusTarget,
  at: (point: Point) => Point,
  page: { x: number; y: number; w: number; h: number },
  size: number,
): DrawOp[] {
  const pad = 7 * size
  const ring = boundsOf(points.map(at))
  const b = { x: ring.x - pad, y: ring.y - pad, w: ring.w + 2 * pad, h: ring.h + 2 * pad }
  const long = 34 * size
  const gap = 8 * size
  const half = 6 * size
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2]
  // Where the point is and which way it faces: from the left if that fits, as UNBC draws it.
  const ways: { tip: Point; to: Point }[] = [
    { tip: [b.x - gap, cy], to: [1, 0] },
    { tip: [b.x + b.w + gap, cy], to: [-1, 0] },
    { tip: [cx, b.y - gap], to: [0, 1] },
    { tip: [cx, b.y + b.h + gap], to: [0, -1] },
  ]
  const fits = ({ tip: [x, y], to: [dx, dy] }: (typeof ways)[number]) => {
    const [tx, ty] = [x - dx * long, y - dy * long]
    return tx > page.x && tx < page.x + page.w && ty > page.y && ty < page.y + page.h
  }
  const { tip, to } = ways.find(fits) ?? ways[0]
  const p = (back: number, side: number): Point => [
    tip[0] - to[0] * back - to[1] * side,
    tip[1] - to[1] * back + to[0] * side,
  ]
  const stroke = { color: POINTER, width: 1.8 * size, join: 'miter' as const }
  return [
    { op: 'rect', ...b, stroke },
    {
      op: 'path',
      parts: [
        [
          p(0, 0),
          p(half * 2, -half * 1.7),
          p(half * 2, -half * 0.8),
          p(long, -half * 0.8),
          p(long, half * 0.8),
          p(half * 2, half * 0.8),
          p(half * 2, half * 1.7),
        ],
      ],
      closed: true,
      fill: '#ffffff',
      stroke,
    },
  ]
}
