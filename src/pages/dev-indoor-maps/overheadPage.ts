/**
 * The campus from above in the design of UNBC's Overhead Campus Map: dark buildings with heavy numbers, the
 * Agora in pale green, thin lines, and a directory. Drawn from the campus's own lines (`campus-site.json`). No DOM.
 */
import { rectRing, type DrawOp, type Point } from '@/lib/mapSheet/drawOps'
import type { CampusSite } from './campusSite'
import {
  buildingNames,
  drawnAlready,
  entranceArrow,
  pointer,
  SITE_NOTICE,
  type CampusEntrance,
  type CampusTarget,
} from './campusPage'
import { area, planPaperSize, symbolOps, type PageOptions, type PlanPage, type PlanSymbol } from './floorPlan'
import { sheetFaces, type FaceId } from './overheadFaces'

/** UNBC's page in points, the size of legal paper. Every place below that is not on the ground is on it. */
const SHEET = { w: 1008, h: 612 }
/** Left white at its edges, where a printer cannot print. */
const EDGE = 18
/** Points in a metre on the ground, and where the drawing's origin is. */
const SCALE = 0.91306
const ORIGIN: Point = [657.43, 351.73]

const BUILDING = '#3c3a3d'
const AGORA = '#b8cec5'
const ARROW = '#9bbaad'
const LINE = '#535456'
const STALL = '#a3a3a5'
const INK = '#231f20'
const GREY = '#918f90'
const NOTE = '#7b7979'

/** In the directory, where its name is longer than on the map. */
const inFull: Record<string, string> = {
  '06': 'Conference Centre & Northern University Student Centre',
  '07': 'Agora Courtyard',
}
/** The middle of each number. */
const numbers: Record<string, Point> = {
  '03': [519.2, 391.5],
  '04': [687.8, 308.9],
  '05': [657.5, 397.1],
  '06': [538.5, 321.9],
  '07': [598.5, 370.3],
  '08': [743.3, 332.6],
  '09': [731.4, 391.1],
  '10': [805.3, 329.6],
  '14': [254.6, 445.7],
}
/** The other buildings' names, where the first row starts. Most have a line from a dot on the building. */
const named: {
  id: string
  rows?: string[]
  at: Point
  dot?: Point
  line?: Point
  /** Where its rows end instead when a symbol stands on them. */
  aside?: number
}[] = [
  { id: '18', at: [530.4, 129.3], dot: [510.9, 128], line: [529.1, 128] },
  { id: '17', at: [549, 183.6], dot: [550, 196.9], line: [550, 186] },
  { id: '16', at: [385.6, 142.6] },
  { id: '19', at: [671.1, 163.7], dot: [658, 162], line: [668.3, 162] },
  {
    id: '11',
    rows: ['I.K. Barber Enhanced', 'Forestry Laboratory'],
    at: [709.8, 226.3],
    dot: [692.2, 225.1],
    line: [706.9, 225.1],
  },
  { id: '02', at: [641.1, 285], dot: [633, 283.7], line: [638.8, 283.7] },
  {
    id: '20',
    rows: ['Facilities', 'Management', 'Building'],
    at: [591.9, 303.8],
    dot: [592.9, 291.3],
    line: [592.9, 297],
    aside: 594.5,
  },
  { id: '12', at: [864.6, 318], dot: [865.6, 368], line: [865.6, 320.5] },
]
/** The roads and the lots, where the first row starts. */
const roads: { rows: string[]; at: Point; angle: number }[] = [
  { rows: ['Ring Road'], at: [462.8, 234.3], angle: -9.7 },
  { rows: ['Ring Road'], at: [448.9, 465.5], angle: -0.6 },
  { rows: ['Ceremonial Loop', 'and Bus Stop'], at: [447.6, 329], angle: -15.7 },
  { rows: ['Residence', 'Parking Lot'], at: [385.4, 242.6], angle: 75.3 },
  { rows: ['Parking Lot A'], at: [526, 502.6], angle: 17.4 },
  { rows: ['Parking Lot B'], at: [712, 509.8], angle: 17.4 },
  { rows: ['Parking Lot C'], at: [814.6, 458.8], angle: 16 },
  { rows: ['Main Entrance to Campus'], at: [107.6, 370.9], angle: 10.7 },
]
/** Where the roads off the page go, with an arrow. */
const notes: { rows: string[]; at: Point; angle: number }[] = [
  { rows: ['Tyner Boulevard', 'To College Heights &', 'Highway 16'], at: [103.4, 346.4], angle: 87.5 },
  { rows: ['University Way', 'To Downtown Prince George', '& Highway 97'], at: [97.6, 482.2], angle: 87.5 },
  { rows: ['To Cranbrook Hill Greenway', 'and Forests for the World'], at: [359.4, 64.4], angle: -48.6 },
]
const directory = { x: 114.6, y: 120.5, numbers: 123.4, names: 144.2, first: 171.3, step: 11.77 }
const title = { x: 928.6, y: 553 }
/** Under the Sport Centre, for the legend: its first row, its columns and its rows. */
const legend = { x: 246, y: 520, w: 98, h: 11, rows: 7 }

/** "December 24, 2026" as "December 2026". */
const monthOf = (date: string) => date.replace(/^(\p{L}+) \d+, (\d{4})$/u, '$1 $2')

export function overheadPage(
  site: CampusSite,
  options: PageOptions & {
    target?: CampusTarget
    symbols?: readonly PlanSymbol[]
    entrances?: readonly CampusEntrance[]
  },
): PlanPage {
  const { target, entrances = [] } = options
  const { width, height } = planPaperSize(options.paper, 'landscape')
  const k = Math.min(width / SHEET.w, height / SHEET.h)
  const [dx, dy] = [(width - SHEET.w * k) / 2, (height - SHEET.h * k) / 2]
  const on = ([x, y]: Point): Point => [dx + x * k, dy + y * k]
  /** North is to the right, as UNBC prints it: east goes down the page. */
  const at = ([east, north]: Point) => on([ORIGIN[0] + north * SCALE, ORIGIN[1] + east * SCALE])
  const inside = ([x, y]: Point) =>
    x > dx + EDGE * k && x < dx + (SHEET.w - EDGE) * k && y > dy + EDGE * k && y < dy + (SHEET.h - EDGE) * k

  const say = (
    face: FaceId,
    size: number,
    color: string,
    value: string,
    spot: Point,
    more: Partial<Extract<DrawOp, { op: 'text' }>> = {},
  ): DrawOp => ({
    op: 'text',
    x: spot[0],
    y: spot[1],
    text: value,
    size: size * k,
    color,
    face: sheetFaces[face].face,
    style: sheetFaces[face].plain,
    ...more,
  })
  /** Rows of words from the first one down, turned about its start. */
  const rows = (
    face: FaceId,
    size: number,
    color: string,
    words: readonly string[],
    [x, y]: Point,
    { angle = 0, leading = 1, ...more }: Partial<Extract<DrawOp, { op: 'text' }>> & { leading?: number } = {},
  ) => {
    const a = (angle * Math.PI) / 180
    return words.map((row, i) =>
      say(
        face,
        size,
        color,
        row,
        on([x + i * size * leading * Math.sin(a), y + i * size * leading * Math.cos(a)]),
        angle ? { angle, ...more } : more,
      ),
    )
  }
  const lines = (parts: readonly Point[][], color: string, thick: number): DrawOp => ({
    op: 'path',
    parts: parts.map((part) => part.map(at)),
    closed: false,
    stroke: { color, width: thick * k, join: 'round' },
  })
  const arrow = (points: Point[]): DrawOp[] => {
    const outline = points.map(at)
    const [[tx, ty], , [nx, ny]] = outline
    const head = Math.hypot(nx - tx, ny - ty)
    // The large ones, for the roads off the page, have a shorter tail for their size.
    const large = head > 5 * k
    const along = (share: number): Point => [tx + (nx - tx) * share, ty + (ny - ty) * share]
    return [
      {
        op: 'path',
        parts: [[along(0.93), along(large ? 1.89 : 2.79)]],
        closed: false,
        stroke: { color: ARROW, width: (large ? 0.88 : 0.45) * k },
      },
      area([outline], ARROW),
    ]
  }
  const building = (fill: string, only: (id: string) => boolean) =>
    site.buildings
      .filter(({ id }) => only(id))
      .flatMap(({ parts }) =>
        parts.map((rings) =>
          area(
            rings.map((ring) => ring.map(at)),
            fill,
          ),
        ),
      )
  const placed = (options.symbols ?? []).filter(
    ({ kind, position }) => !drawnAlready.has(kind) && inside(at(position as Point)),
  )
  // Muster points last, so that no other symbol covers a number.
  placed.sort((a, b) => Number(!!a.number) - Number(!!b.number))
  const covered = ([x, y]: Point) =>
    placed.some(({ position }) => {
      const [px, py] = at(position as Point)
      return px > dx + (x - 4) * k && px < dx + (x + 42) * k && py > dy + (y - 9) * k && py < dy + (y + 17) * k
    })
  const halo = { color: '#ffffff', width: 2 * k }
  const words: DrawOp[] = [
    ...roads.flatMap(({ rows: words, at: spot, angle }) =>
      rows('condensed-bold', 8, GREY, words, spot, { angle, leading: 1.13, halo }),
    ),
    ...Object.entries(numbers).map(([id, spot]) =>
      say('black', 18, id === '07' ? BUILDING : '#ffffff', String(+id), on(spot), {
        align: 'center',
        baseline: 'middle',
      }),
    ),
    ...named.flatMap(({ id, rows: split, at: spot, aside }) => {
      const beside = aside && covered(spot)
      const start: Point = beside ? [aside, spot[1]] : spot
      return rows('bold', 6, '#000000', split ?? [buildingNames[id]], start, {
        halo,
        align: beside ? 'right' : 'left',
      })
    }),
  ]
  const keys = [
    ...(entrances.length
      ? [{ label: 'Entrance', draw: ([x, y]: Point) => entranceArrow([x + 8 * k, y], [x + 9 * k, y], 8 * k, []) }]
      : []),
    ...[...new Map(placed.map((symbol) => [symbol.kind, symbol])).values()].map((symbol) => ({
      label: symbol.label,
      draw: ([x, y]: Point) => symbolOps({ ...symbol, number: undefined }, x + 4 * k, y, 8 * k),
    })),
  ]
  const written = words.flatMap((op) => {
    if (op.op !== 'text') return []
    const a = ((op.angle ?? 0) * Math.PI) / 180
    const half = op.text.length * op.size * 0.27
    const ahead = op.align === 'center' ? 0 : half
    const up = op.baseline === 'middle' ? 0 : op.size * 0.36
    return [
      {
        x: op.x + ahead * Math.cos(a) - up * Math.sin(a),
        y: op.y - ahead * Math.sin(a) - up * Math.cos(a),
        a,
        half,
        points: op.size,
      },
    ]
  })
  const [x0, y0] = on([EDGE, EDGE])
  const page = { x: x0, y: y0, w: (SHEET.w - 2 * EDGE) * k, h: (SHEET.h - 2 * EDGE) * k }
  return {
    width,
    height,
    title: 'Overhead campus map' + (target ? ', ' + target.name : ''),
    ops: [
      { op: 'rect', x: 0, y: 0, w: width, h: height, fill: '#ffffff' },
      { op: 'clip', parts: [rectRing(page.x, page.y, page.w, page.h)] },
      ...site.lots.map((lot) => lines(lot.lines, STALL, 0.25)),
      lines([...site.edges, ...site.lots.flatMap((lot) => lot.kerbs)], LINE, 0.3),
      ...site.arrows.flatMap(arrow),
      ...building(AGORA, (id) => id === '07'),
      ...building(BUILDING, (id) => id !== '07'),
      ...named.flatMap(({ dot, line }): DrawOp[] =>
        dot && line
          ? [
              { op: 'path', parts: [[on(dot), on(line)]], closed: false, stroke: { color: '#000000', width: 0.3 * k } },
              {
                op: 'circle',
                x: on(dot)[0],
                y: on(dot)[1],
                r: 0.95 * k,
                fill: '#ffffff',
                stroke: { color: '#000000', width: 0.3 * k },
              },
            ]
          : [],
      ),
      ...entrances.flatMap((door) => entranceArrow(at(door.at), at(door.inside), 7 * k, written)),
      ...words,
      ...notes.flatMap(({ rows: lines, at: spot, angle }) => rows('condensed-italic', 8, NOTE, lines, spot, { angle })),
      ...placed.flatMap((symbol) => {
        const [x, y] = at(symbol.position as Point)
        return symbolOps(symbol, x, y, 10 * k)
      }),
      ...(target ? pointer(target, at, page, 1.3 * k) : []),
      { op: 'restore' },
      ...rows('black', 24, INK, ['Main Building', 'Directory'], [directory.x, directory.y], { leading: 0.875 }),
      ...Object.keys(numbers)
        .sort()
        .flatMap((id, i) => {
          const y = directory.first + i * directory.step
          return [
            say('black', 11.77, BUILDING, String(+id), on([directory.numbers, y]), { align: 'center' }),
            say('bold', 8, GREY, inFull[id] ?? buildingNames[id], on([directory.names, y])),
          ]
        }),
      ...keys.flatMap(({ label, draw }, i) => {
        const [x, y] = [legend.x + Math.floor(i / legend.rows) * legend.w, legend.y + (i % legend.rows) * legend.h]
        return [...draw(on([x, y])), say('bold', 6, INK, label, on([x + 12, y]), { baseline: 'middle' })]
      }),
      say('bold', 8, INK, 'Overhead Campus Map', on([title.x, title.y]), { align: 'right' }),
      say('light-italic', 7, INK, 'Updated ' + monthOf(options.date), on([title.x, title.y + 8.4]), { align: 'right' }),
      ...rows('light-italic', 4.8, NOTE, SITE_NOTICE.split(/(?<=\.) /), [title.x, title.y + 17], {
        align: 'right',
        leading: 1.2,
      }),
    ],
  }
}
