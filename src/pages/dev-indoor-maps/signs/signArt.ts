/**
 * What a sign looks like, as shapes and words: `sign-designs.json` has every design of the campus, outdoors, on a building
 * and indoors. The map, the walk, the buildings and the Signs page all draw from it (docs/indoor-maps.md, "The signs").
 *
 * Metres, `right` as somebody reading the sign sees it and from its middle, `up` from the ground, or from its own foot for
 * one on a building. What comes later is painted over what comes before. No DOM, and nothing only a bundler can load.
 */
import { cutShape, type Patch, type Spot } from './cutShape.ts'
import { ribbon } from './ribbon.ts'
import { faces, hasLetters, written, type Face } from './signLetters.ts'

export type { Patch, Spot } from './cutShape.ts'
export type Colour = `#${string}`

interface Common {
  /** What it is, for the list. */
  name?: string
  fill: Colour
  /** A metal sheet of its own: on a post it has a bare back and a clamp. */
  plate?: true
  /** Degrees to the left, about its own middle. */
  turn?: number
}
export type SignItem = Common &
  (
    | { type: 'rect'; x: number; y: number; w: number; h: number; round?: number }
    /** `x` and `y` are its middle. */
    | { type: 'ellipse'; x: number; y: number; rx: number; ry: number }
    | { type: 'shape'; points: Spot[]; holes?: Spot[][] }
    | { type: 'line'; points: Spot[]; wide: number; closed?: true; arrow?: 'start' | 'end' | 'both' }
    /** Words that can be read on the sign itself. `y` is the line they stand on, `most` the widest that they may be. */
    | { type: 'text'; text: string; x: number; y: number; size: number; face?: Face; align?: Align; most?: number }
    /** Where a mark's own words go (`says`), a row under a row. Without any it has plain lines. */
    | { type: 'said'; x: number; y: number; size: number; step: number; most: number; face?: Face }
    /** Words that are there but cannot be read: a plain line for each, as a share of `w`. Never made up. */
    | { type: 'print'; x: number; y: number; w: number; step: number; rows: number[]; align?: Align }
  )
export type Align = 'left' | 'middle' | 'right'
export type ItemType = SignItem['type']

/** A block of the sign itself: a board, a post or a foot. */
export interface SignBlock {
  name?: string
  fill: Colour
  /** Its middle. */
  x?: number
  w: number
  thick: number
  /** Without one it stands in the ground. */
  low?: number
  high: number
  /** How far it stands in front of the sign's own line. */
  ahead?: number
}
export const groups = {
  campus: 'Campus signs',
  road: 'Road signs',
  building: 'On buildings',
  indoors: 'Indoors',
} as const
export type SignGroup = keyof typeof groups
/** What holds a design that blocks cannot build (`signPieces.ts`). */
export const frames = ['pillar', 'round', 'society', 'gabled', 'stand'] as const
export interface SignDesign {
  /** Lowercase letters, digits and dashes. A mark has it as its `shape`, and a building's part as its `design`. */
  id: string
  name: string
  group: SignGroup
  /** What it was drawn from, and what of it is not certain. */
  note?: string
  /** The number of the British Columbia road sign that it was taken from, as SignForge has it (`roadSigns.ts`). */
  from?: string
  /** The id of the design on its other side, for a mark that is read from both. Without it both sides are the same. */
  back?: string
  /** On a post of its own, which may be inside a lamp post: how far its plates stand from the middle of it. */
  post?: number
  /** How thick the sign is where it is painted, both sides together. */
  thick?: number
  /** How far in front of the mark it hangs. */
  ahead?: number
  frame?: (typeof frames)[number]
  blocks?: SignBlock[]
  items: SignItem[]
}
export interface DesignsFile {
  format: 'sign-designs'
  version: 1
  designs: SignDesign[]
}

const box = (l: number, low: number, r: number, high: number): Spot[] => [
  [l, low],
  [r, low],
  [r, high],
  [l, high],
]
const arc = (x: number, y: number, rx: number, ry: number, from: number, to: number, steps: number): Spot[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const turn = from + ((to - from) * i) / steps
    return [x + rx * Math.cos(turn), y + ry * Math.sin(turn)]
  })
/** Corners round an ellipse: enough to look round from where it is read, and few on a small one. */
const sidesOf = (reach: number) => Math.max(8, Math.min(32, 4 * Math.round(3 + reach * 16)))

/** A line as strips, with its arrow heads. */
function strokes(points: Spot[], wide: number, closed: boolean, arrow?: 'start' | 'end' | 'both'): Patch[] {
  const line = closed ? [...points, points[0]] : points.map((p): Spot => [...p])
  const out: Patch[] = []
  const head = (at: Spot, before: Spot): Spot => {
    const far = Math.hypot(at[0] - before[0], at[1] - before[1]) || 1
    const [a, b] = [(at[0] - before[0]) / far, (at[1] - before[1]) / far]
    const back: Spot = [at[0] - a * wide * 2.6, at[1] - b * wide * 2.6]
    const half = wide * 1.7
    out.push({ outline: [at, [back[0] - b * half, back[1] + a * half], [back[0] + b * half, back[1] - a * half]] })
    return [back[0] + a * wide * 0.1, back[1] + b * wide * 0.1]
  }
  if (arrow === 'end' || arrow === 'both') {
    line[line.length - 1] = head(line[line.length - 1], line[line.length - 2])
  }
  if (arrow === 'start' || arrow === 'both') {
    line[0] = head(line[0], line[1])
  }
  for (const outline of ribbon(line, wide)) out.push({ outline })
  return out
}

const startOf = (x: number, wide: number, align: Align = 'left') =>
  x - (align === 'left' ? 0 : align === 'middle' ? wide / 2 : wide)
function words(text: string, x: number, y: number, size: number, face?: Face, align?: Align, most?: number): Patch[] {
  const full = written(text, 1, face)
  const own = most && full.wide * size > most ? most / full.wide : size
  const from = startOf(x, full.wide * own, align)
  const put = (ring: readonly Spot[]) => ring.map(([r, u]): Spot => [from + r * own, y + u * own])
  return full.patches.map(({ outline, holes }) => ({ outline: put(outline), holes: holes?.map(put) }))
}

function upright(item: SignItem, says: readonly string[]): Patch[] {
  switch (item.type) {
    case 'rect': {
      const { x, y, w, h } = item
      const round = Math.min(item.round ?? 0, w / 2, h / 2)
      if (!round) return [{ outline: box(x, y, x + w, y + h) }]
      const steps = sidesOf(round) / 4
      const corner = (cx: number, cy: number, i: number) =>
        arc(cx, cy, round, round, (i * Math.PI) / 2, ((i + 1) * Math.PI) / 2, steps)
      return [
        {
          outline: [
            ...corner(x + w - round, y + h - round, 0),
            ...corner(x + round, y + h - round, 1),
            ...corner(x + round, y + round, 2),
            ...corner(x + w - round, y + round, 3),
          ],
        },
      ]
    }
    case 'ellipse': {
      const sides = sidesOf(Math.max(item.rx, item.ry))
      return [{ outline: arc(item.x, item.y, item.rx, item.ry, 0, 2 * Math.PI, sides).slice(0, -1) }]
    }
    case 'shape':
      return [{ outline: item.points, holes: item.holes }]
    case 'line':
      return strokes(item.points, item.wide, !!item.closed, item.arrow)
    case 'text':
      return words(item.text, item.x, item.y, item.size, item.face, item.align, item.most)
    case 'said':
      if (!says.length)
        return [0.7, 1].map((long, i) => {
          const top = item.y + item.size - i * item.step
          return { outline: box(item.x, top - item.size * 0.7, item.x + long * item.most, top) }
        })
      return says.flatMap((row, i) =>
        words(row, item.x, item.y - i * item.step, item.size, item.face, 'left', item.most),
      )
    case 'print':
      return item.rows.map((long, i) => {
        const from = startOf(item.x, long * item.w, item.align)
        const top = item.y - i * item.step
        return { outline: box(from, top - item.step * 0.45, from + long * item.w, top) }
      })
  }
}

export interface Bounds {
  l: number
  low: number
  r: number
  high: number
}
export function boundsOf(spots: readonly Spot[]): Bounds {
  let [l, low, r, high] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of spots) {
    if (x < l) l = x
    if (x > r) r = x
    if (y < low) low = y
    if (y > high) high = y
  }
  return { l, low, r, high }
}
const noWords: readonly string[] = []
/** The flat pieces of one item. */
export function patchesOf(item: SignItem, says = noWords): Patch[] {
  const flat = upright(item, says)
  if (!item.turn) return flat
  const { l, r, low, high } = boundsOf(flat.flatMap(({ outline }) => outline))
  const [x, y, turn] = [(l + r) / 2, (low + high) / 2, (item.turn * Math.PI) / 180]
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const turned = ([a, b]: Spot): Spot => [x + (a - x) * c - (b - y) * s, y + (a - x) * s + (b - y) * c]
  return flat.map(({ outline, holes }) => ({ outline: outline.map(turned), holes: holes?.map((h) => h.map(turned)) }))
}
export const itemBounds = (item: SignItem, says = noWords) =>
  boundsOf(patchesOf(item, says).flatMap(({ outline }) => outline))

export interface Layer {
  item: SignItem
  patches: Patch[]
  bounds: Bounds
  /** How many coats of paint are under it. */
  coat: number
}
const over = (a: Bounds, b: Bounds) => a.l < b.r && b.l < a.r && a.low < b.high && b.low < a.high
/** Every item with its place in the stack: only what lies over something else has to stand off it. */
export function layersOf({ items }: Pick<SignDesign, 'items'>, says = noWords): Layer[] {
  const out: Layer[] = []
  for (const item of items) {
    const patches = patchesOf(item, says)
    const bounds = boundsOf(patches.flatMap(({ outline }) => outline))
    const under = out.filter((layer) => over(layer.bounds, bounds)).map(({ coat }) => coat)
    out.push({ item, patches, bounds, coat: under.length ? Math.max(...under) + 1 : 0 })
  }
  return out
}

/** One item's triangles, three corners each. */
export const trianglesOf = (patches: readonly Patch[]) =>
  patches.flatMap(({ outline, holes }) => (outline.length === 4 && !holes ? fan(outline) : cutShape(outline, holes)))
/** Four corners of a strip or a box. One that turns inwards is cut like any other shape. */
function fan(four: Spot[]): Spot[] {
  const way = four.map(([x, y], i) => {
    const [[a, b], [c, d]] = [four[(i + 1) % 4], four[(i + 2) % 4]]
    return (a - x) * (d - b) - (b - y) * (c - a)
  })
  const one = way.every((w) => w >= 0) || way.every((w) => w <= 0)
  return one ? [four[0], four[1], four[2], four[0], four[2], four[3]] : cutShape(four)
}

/** How far a design reaches, its blocks and posts too. `ground` is where those without a foot of their own end. */
export function designBounds(design: SignDesign, says = noWords, ground = 0): Bounds {
  const spots: Spot[] = layersOf(design, says)
    .filter(({ patches }) => patches.length)
    .flatMap(({ bounds: { l, low, r, high } }) => box(l, low, r, high))
  for (const { x = 0, w, low = ground, high } of design.blocks ?? [])
    spots.push(...box(x - w / 2, low, x + w / 2, high))
  if (design.post !== undefined) spots.push([0, ground])
  return spots.length ? boundsOf(spots) : { l: -0.5, low: 0, r: 0.5, high: 1 }
}

/** Parts of a colour, 0 to 255. */
export const rgbOf = (fill: string): [number, number, number] => [
  parseInt(fill.slice(1, 3), 16),
  parseInt(fill.slice(3, 5), 16),
  parseInt(fill.slice(5, 7), 16),
]
/** The closest of some paints, for a building, which has only its own materials. */
export function nearestPaint<T>(fill: string, paints: readonly (readonly [Colour, T])[]): T {
  const own = rgbOf(fill)
  const far = ([colour]: readonly [Colour, T]) => rgbOf(colour).reduce((sum, v, k) => sum + (v - own[k]) ** 2, 0)
  return paints.reduce((best, next) => (far(next) < far(best) ? next : best))[1]
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const size = (value: unknown, least = -20, most = 20) =>
  typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most
const some = (value: unknown, least: number, most: number) => value === undefined || size(value, least, most)
const isColour = (value: unknown): value is Colour => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)
const ring = (value: unknown, least: number) =>
  Array.isArray(value) &&
  value.length >= least &&
  value.length <= 400 &&
  value.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => size(v)))
const isFace = (value: unknown) => value === undefined || (typeof value === 'string' && Object.hasOwn(faces, value))
const aligns: unknown[] = [undefined, 'left', 'middle', 'right']
const THIN = 0.001

const checks: Record<ItemType, { fields: string[]; ok: (item: Record<string, unknown>) => boolean }> = {
  rect: {
    fields: ['x', 'y', 'w', 'h', 'round'],
    ok: ({ x, y, w, h, round }) =>
      [x, y].every((v) => size(v)) && [w, h].every((v) => size(v, THIN)) && some(round, 0, 5),
  },
  ellipse: {
    fields: ['x', 'y', 'rx', 'ry'],
    ok: ({ x, y, rx, ry }) => [x, y].every((v) => size(v)) && [rx, ry].every((v) => size(v, THIN)),
  },
  shape: {
    fields: ['points', 'holes'],
    ok: ({ points, holes }) =>
      ring(points, 3) && (holes === undefined || (Array.isArray(holes) && holes.every((hole) => ring(hole, 3)))),
  },
  line: {
    fields: ['points', 'wide', 'closed', 'arrow'],
    ok: ({ points, wide, closed, arrow }) =>
      ring(points, 2) &&
      size(wide, THIN, 5) &&
      (closed === undefined || closed === true) &&
      [undefined, 'start', 'end', 'both'].includes(arrow as string),
  },
  text: {
    fields: ['text', 'x', 'y', 'size', 'face', 'align', 'most'],
    ok: (item) =>
      typeof item.text === 'string' &&
      item.text.trim() !== '' &&
      [item.x, item.y].every((v) => size(v)) &&
      size(item.size, THIN, 5) &&
      isFace(item.face) &&
      some(item.most, THIN, 20) &&
      aligns.includes(item.align),
  },
  said: {
    fields: ['x', 'y', 'size', 'step', 'most', 'face'],
    ok: (item) =>
      [item.x, item.y].every((v) => size(v)) &&
      [item.size, item.step, item.most].every((v) => size(v, THIN)) &&
      isFace(item.face),
  },
  print: {
    fields: ['x', 'y', 'w', 'step', 'rows', 'align'],
    ok: ({ x, y, w, step, rows, align }) =>
      [x, y].every((v) => size(v)) &&
      [w, step].every((v) => size(v, THIN)) &&
      Array.isArray(rows) &&
      rows.length > 0 &&
      rows.length <= 40 &&
      rows.every((v) => size(v, 0.02, 1)) &&
      aligns.includes(align),
  },
}
const only = (value: Record<string, unknown>, fields: readonly string[]) =>
  Object.keys(value).filter((key) => !fields.includes(key))
const common = ['type', 'name', 'fill', 'plate', 'turn']
const isId = (id: unknown) => typeof id === 'string' && /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id)
/** What is wrong with a design, in words for the person who drew it. */
export function designProblems(value: unknown): string[] {
  if (!record(value)) return ['It is not a design.']
  const problems: string[] = []
  const { id, name, group, note, from, back, post, thick, ahead, frame, blocks = [], items } = value
  if (!isId(id)) problems.push('The id must be lowercase letters, digits and dashes, starting with a letter.')
  if (typeof name !== 'string' || !name.trim()) problems.push('It needs a name.')
  if (typeof group !== 'string' || !Object.hasOwn(groups, group)) problems.push(`There is no group "${String(group)}".`)
  if (note !== undefined && typeof note !== 'string') problems.push('The note must be words.')
  if (from !== undefined && (typeof from !== 'string' || !/^[\w() -]{1,40}$/.test(from)))
    problems.push('The number of its road sign cannot be one.')
  if (back !== undefined && !isId(back)) problems.push('Its other side cannot be an id.')
  if (!some(post, 0, 1) || !some(thick, 0, 2) || !some(ahead, -2, 2)) problems.push('A distance is out of range.')
  if (frame !== undefined && !frames.some((f) => f === frame)) problems.push(`There is no frame "${String(frame)}".`)
  const extra = only(value, [
    'id',
    'name',
    'group',
    'note',
    'from',
    'back',
    'post',
    'thick',
    'ahead',
    'frame',
    'blocks',
    'items',
  ])
  if (extra.length) problems.push(`"${extra.join('", "')}" is not known.`)
  if (!Array.isArray(items)) problems.push('It has no list of shapes.')
  else if (items.length > 600) problems.push('It has more than 600 shapes.')
  else
    items.forEach((item: unknown, i) => {
      const at = `Shape ${i + 1}`
      if (!record(item) || typeof item.type !== 'string' || !Object.hasOwn(checks, item.type))
        return problems.push(`${at} is of no known kind.`)
      const check = checks[item.type as ItemType]
      const odd = only(item, [...common, ...check.fields])
      if (odd.length) problems.push(`${at}: "${odd.join('", "')}" is not known.`)
      if (!isColour(item.fill)) problems.push(`${at} needs a colour such as #1a6b54.`)
      if (item.name !== undefined && typeof item.name !== 'string') problems.push(`${at} has a name that is not words.`)
      if ((item.plate !== undefined && item.plate !== true) || !some(item.turn, -360, 360) || !check.ok(item))
        problems.push(`${at} has a size or a place that cannot be drawn.`)
      else if (item.type === 'text' && !hasLetters(item.text as string, item.face as Face | undefined))
        problems.push(`${at} has a letter that cannot be drawn.`)
    })
  if (!Array.isArray(blocks)) problems.push('Its boards and posts are not a list.')
  else
    blocks.forEach((block: unknown, i) => {
      const ok =
        record(block) &&
        !only(block, ['name', 'fill', 'x', 'w', 'thick', 'low', 'high', 'ahead']).length &&
        isColour(block.fill) &&
        size(block.w, THIN) &&
        size(block.thick, THIN, 5) &&
        size(block.high) &&
        some(block.x, -20, 20) &&
        some(block.ahead, -5, 5) &&
        some(block.low, -5, 20) &&
        ((block.low as number | undefined) ?? 0) < (block.high as number)
      if (!ok) problems.push(`Board or post ${i + 1} cannot be built.`)
    })
  return problems
}

/** Reads the designs, and names the first that is wrong. */
export function readDesigns(value: unknown): SignDesign[] {
  if (!record(value) || value.format !== 'sign-designs' || value.version !== 1 || !Array.isArray(value.designs))
    throw Error('This is not a file of sign designs.')
  const seen = new Set<string>()
  for (const design of value.designs as unknown[]) {
    const [problem] = designProblems(design)
    const id = record(design) ? String(design.id) : '?'
    if (problem) throw Error(`The sign "${id}": ${problem}`)
    if (seen.has(id)) throw Error(`Two signs have the id "${id}".`)
    seen.add(id)
  }
  const designs = value.designs as SignDesign[]
  const lost = designs.find(({ back }) => back !== undefined && !seen.has(back))
  if (lost) throw Error(`The sign "${lost.id}": there is no sign "${lost.back}" for its other side.`)
  return designs
}

const round = (value: unknown): unknown =>
  typeof value === 'number'
    ? Number(value.toFixed(4))
    : Array.isArray(value)
      ? value.map(round)
      : record(value)
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, round(v)]))
        : value
/** The file's own text: a line to a shape, so that a change to one is a change to one line. */
export function formatDesigns(designs: readonly SignDesign[]): string {
  const rows = (list: readonly unknown[], pad: string) =>
    list.length ? `[\n${list.map((row) => pad + '  ' + JSON.stringify(round(row))).join(',\n')}\n${pad}]` : '[]'
  const one = ({ blocks, items, ...rest }: SignDesign) => {
    const head = Object.entries(rest)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `      ${JSON.stringify(key)}: ${JSON.stringify(round(value))}`)
    if (blocks?.length) head.push(`      "blocks": ${rows(blocks, '      ')}`)
    return `    {\n${[...head, `      "items": ${rows(items, '      ')}`].join(',\n')}\n    }`
  }
  return `{\n  "format": "sign-designs",\n  "version": 1,\n  "designs": [\n${designs.map(one).join(',\n')}\n  ]\n}\n`
}
