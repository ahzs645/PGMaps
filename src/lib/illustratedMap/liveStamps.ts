/**
 * The small drawings that stand on the live illustrated map as it zooms: trees in the drawing's own
 * two constructions (`evergreenMarkup`, `mossTreeMarkup`) and mountains built here from their
 * ridges, in the drawing's palette. One sheet of equal cells, as SVG. No DOM.
 */
import { MAP_PALETTE } from './layout'
import { STAMP_SHEET } from './liveGrowth'
import { evergreenMarkup, mossTreeMarkup } from './symbols'

/** Side of a cell in the sheet's own units. */
export const STAMP_CELL = 100
const GROUND = STAMP_SHEET.anchor[1] * STAMP_CELL

const n = (value: number) => Number(value.toFixed(2))
const at = (svg: string, x: number, y: number) => `<g transform="translate(${n(x)} ${n(y)})">${svg}</g>`

type Point = [number, number]
const line = (points: readonly Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('')

/**
 * A mountain from its outline: paper inside, so it hides what stands behind it; a firm ridge line;
 * and on its shaded side short strokes down the slope, in the hatch's own green, ending where the
 * drawing's hatch begins.
 */
function mountain(outline: readonly Point[], spurs: readonly Point[][], shade: readonly [Point, Point][]): string {
  const { paper, emerald, moss } = MAP_PALETTE
  return (
    `<path d="${line(outline)}Z" fill="${paper}"/>` +
    shade
      .map(
        ([a, b]) =>
          `<path d="M${n(a[0])} ${n(a[1])}Q${n((a[0] + b[0]) / 2 + 2)} ${n((a[1] + b[1]) / 2)} ${n(b[0])} ${n(b[1])}" fill="none" stroke="${moss}" stroke-width="3.6" stroke-linecap="round"/>`,
      )
      .join('') +
    spurs
      .map(
        (spur) =>
          `<path d="${line(spur)}" fill="none" stroke="${emerald}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
      )
      .join('') +
    `<path d="${line(outline)}" fill="none" stroke="${emerald}" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>`
  )
}

/** Strokes from a falling ridge down towards the ground. */
function shadeUnder(ridge: readonly Point[], count: number, lean: number): [Point, Point][] {
  const out: [Point, Point][] = []
  const first = ridge[0]
  const last = ridge[ridge.length - 1]
  for (let i = 1; i <= count; i++) {
    const x = first[0] + ((last[0] - first[0]) * i) / (count + 1)
    let y = last[1]
    for (let k = 1; k < ridge.length; k++) {
      const [a, b] = [ridge[k - 1], ridge[k]]
      if (x >= a[0] && x <= b[0]) y = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1)
    }
    const top = y + 8
    const room = GROUND - 4 - top
    if (room < 7) continue
    out.push([
      [x - 1, top],
      [x - 1 + lean * room, top + room * (0.5 + 0.3 * ((i * 7) % 3 === 0 ? 1 : 0))],
    ])
  }
  return out
}

const G = GROUND
/** Six summits: single, twin, leaning, broad, with a shoulder, and a massif. */
const SUMMITS: string[] = (
  [
    [
      [4, G],
      [24, 58],
      [33, 62],
      [52, 10],
      [62, 32],
      [68, 30],
      [82, 64],
      [96, G],
    ],
    [
      [3, G],
      [28, 26],
      [40, 50],
      [47, 44],
      [63, 14],
      [74, 42],
      [80, 44],
      [97, G],
    ],
    [
      [5, G],
      [30, 54],
      [36, 44],
      [44, 46],
      [66, 8],
      [73, 36],
      [79, 38],
      [95, G],
    ],
    [
      [2, G],
      [20, 52],
      [34, 30],
      [48, 18],
      [58, 24],
      [72, 40],
      [84, 66],
      [98, G],
    ],
    [
      [6, G],
      [18, 62],
      [26, 60],
      [45, 12],
      [54, 40],
      [66, 34],
      [78, 60],
      [96, G],
    ],
    [
      [2, G],
      [16, 50],
      [26, 56],
      [42, 16],
      [50, 36],
      [64, 22],
      [78, 54],
      [98, G],
    ],
  ] as Point[][]
).map((outline) => {
  const top = outline.reduce((best, p, i) => (p[1] < outline[best][1] ? i : best), 0)
  const [px, py] = outline[top]
  const right = outline.slice(top)
  // One spur falls from the summit, dividing light from shade; a second marks the near slope.
  const spur: Point[] = [
    [px, py],
    [px - 5, py + (G - py) * 0.26],
    [px + 4, py + (G - py) * 0.46],
    [px - 3, py + (G - py) * 0.7],
  ]
  const near: Point[] = [
    [px * 0.62, py + (G - py) * 0.56],
    [px * 0.58 + 4, py + (G - py) * 0.76],
  ]
  return mountain(outline, [spur, near], shadeUnder(right, 5, 0.12))
})

const HILLS: string[] = (
  [
    [8, 46, 62, 92],
    [4, 34, 54, 96],
    [10, 58, 66, 94],
    [6, 42, 58, 90],
  ] as [number, number, number, number][]
).map(([x0, x1, y1, x2]) => {
  const { paper, emerald, moss } = MAP_PALETTE
  const d = `M${x0} ${G}Q${x1 - 14} ${y1 - 6} ${x1} ${y1}Q${x1 + 16} ${y1 + 4} ${x2} ${G}`
  const strokes = [0.3, 0.52, 0.74]
    .map((t) => {
      const x = x1 + (x2 - x1) * t
      const y = y1 + (G - y1) * t * t + 9
      return y < G - 8
        ? `<path d="M${n(x)} ${n(y)}L${n(x + 2)} ${n(y + (G - 3 - y) * 0.62)}" stroke="${moss}" stroke-width="3.6" stroke-linecap="round"/>`
        : ''
    })
    .join('')
  return `<path d="${d}Z" fill="${paper}"/>${strokes}<path d="${d}" fill="none" stroke="${emerald}" stroke-width="4.2" stroke-linecap="round"/>`
})

/** A tree of `height` standing on the cell's ground line. */
const conifer = (width: number, height: number, phase: number, tiers: number) =>
  at(evergreenMarkup(width, height, phase, tiers), (STAMP_CELL - width) / 2, GROUND - height * 0.96)
const moss = (width: number, height: number, phase: number, colour: string) =>
  at(mossTreeMarkup(width, height, phase, colour, true), (STAMP_CELL - width) / 2, GROUND - height * 0.94)

const CELLS: ReadonlyMap<number, string> = new Map([
  ...[0.2, 1.4, 2.6, 4].map((phase, i): [number, string] => [
    STAMP_SHEET.coast[i],
    conifer(66 + 5 * (i % 2), 92 - 5 * (i % 3), phase, 4),
  ]),
  ...[0.8, 2.1, 3.3].map((phase, i): [number, string] => [STAMP_SHEET.interior[i], conifer(58, 90 - 6 * i, phase, 3)]),
  [STAMP_SHEET.interior[3], moss(72, 88, 0.9, MAP_PALETTE.moss)],
  ...[0.5, 1.9, 3.7].map((phase, i): [number, string] => [
    STAMP_SHEET.northern[i],
    conifer(42 + 4 * i, 90 - 7 * i, phase, 4),
  ]),
  ...[0.4, 1.7, 2.9].map((phase, i): [number, string] => [
    STAMP_SHEET.open[i],
    moss(74 - 4 * i, 84 - 6 * i, phase, i === 1 ? MAP_PALETTE.emerald : MAP_PALETTE.moss),
  ]),
  ...SUMMITS.map((svg, i): [number, string] => [STAMP_SHEET.mountains[i], svg]),
  ...HILLS.map((svg, i): [number, string] => [STAMP_SHEET.hills[i], svg]),
])

/** The whole sheet as one SVG document, `cell` pixels to a cell. */
export function stampSheetSvg(cell: number): string {
  const { columns, rows } = STAMP_SHEET
  // A little smaller than its cell, so a small copy never blends with its neighbour's edge.
  const inset = (svg: string) => at(`<g transform="scale(0.92)">${svg}</g>`, STAMP_CELL * 0.04, GROUND * 0.08)
  const cells = [...CELLS].map(([i, svg]) =>
    at(inset(svg), (i % columns) * STAMP_CELL, Math.floor(i / columns) * STAMP_CELL),
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${columns * cell}" height="${rows * cell}" viewBox="0 0 ${columns * STAMP_CELL} ${rows * STAMP_CELL}">${cells.join('')}</svg>`
}

/** One of the sheet's drawings, in a box `STAMP_CELL` a side. */
export const stampMarkup = (cell: number): string => CELLS.get(cell) ?? ''
