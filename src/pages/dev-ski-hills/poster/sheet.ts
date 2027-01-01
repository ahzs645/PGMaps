/// <reference lib="webworker" />
/** What goes on a poster over its painted ground: runs, lifts, names, callouts, the inset's frame, the key and the title. */
import {
  AREA_COLORS,
  AREA_LABELS,
  BOUNDARY_COLOR,
  LIFT_COLOR,
  ratingColor,
  RATINGS,
  SLOW_COLOR,
  UNRATED_COLOR,
  type Rating,
  type SkiHill,
} from '../skiHill'
import type { PictureLine, TrailPicture } from '../trailMap'
import { SIGN_SIDE } from './messages'
import type { Page } from './page'
import { stretchesOf, type Scenery } from './paint'
import type { Box, Lettering, Pen, Point } from './pen'

const INK = '#16202b'
type Lines = Pick<TrailPicture, 'runs' | 'lifts' | 'areas' | 'boundary'>

const CELL = 6
/** What part of the page is spoken for: lines by whose they are, and names and boxes. */
export class Taken {
  private readonly across: number
  private readonly down: number
  private readonly lines: Int16Array
  private readonly names: Uint8Array
  constructor(w: number, h: number) {
    this.across = Math.ceil(w / CELL)
    this.down = Math.ceil(h / CELL)
    this.lines = new Int16Array(this.across * this.down)
    this.names = new Uint8Array(this.across * this.down)
  }
  private each(box: Box, visit: (k: number) => void): boolean {
    const [x0, y0] = [Math.floor(box.x / CELL), Math.floor(box.y / CELL)]
    const [x1, y1] = [Math.floor((box.x + box.w) / CELL), Math.floor((box.y + box.h) / CELL)]
    if (x0 < 0 || y0 < 0 || x1 >= this.across || y1 >= this.down) return false
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) visit(y * this.across + x)
    return true
  }
  addLine(points: readonly Point[], owner: number) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]]
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3) + 1
      for (let j = 0; j <= n; j++)
        this.each({ x: a[0] + ((b[0] - a[0]) * j) / n - 3, y: a[1] + ((b[1] - a[1]) * j) / n - 3, w: 6, h: 6 }, (k) => {
          this.lines[k] = this.lines[k] === 0 || this.lines[k] === owner ? owner : -1
        })
    }
  }
  addBox(box: Box) {
    this.each(box, (k) => (this.names[k] = 1))
  }
  /** Infinity over a name or off the page; else how many cells of others' lines are under it. */
  cost(box: Box, owner = 0): number {
    let lines = 0
    let names = 0
    const on = this.each(box, (k) => {
      names += this.names[k]
      if (this.lines[k] && this.lines[k] !== owner) lines++
    })
    return !on || names ? Infinity : lines
  }
}

/** The stretches the ground hides, inside the page. */
function hiddenOf(line: PictureLine, w: number, h: number): Point[][] {
  const n = line.xy.length / 2
  const cuts = [...(line.off ?? [])]
  const flipped = { xy: line.xy, off: [0, ...cuts, n].filter((v, _, all) => all.indexOf(v) === all.lastIndexOf(v)) }
  return (cuts.length ? stretchesOf(cuts[0] === 0 ? { xy: line.xy, off: cuts.slice(1) } : flipped) : []).map((part) =>
    part.filter(([x, y]) => x > 4 && y > 4 && x < w - 4 && y < h - 4),
  )
}

/** Text along a stretch of line, the right way up. Null where it does not fit. */
function along(
  pen: Pen,
  text: string,
  size: number,
  path: readonly Point[],
  at: readonly number[],
  from: number,
  badgeRoom: number,
): Lettering | null {
  const width = pen.width(text, size) + badgeRoom
  if (from < 0 || from + width > at[at.length - 1]) return null
  let i = 1
  const spot = (d: number): Point => {
    while (i > 1 && at[i - 1] > d) i--
    while (i < path.length - 1 && at[i] < d) i++
    const t = (d - at[i - 1]) / (at[i] - at[i - 1] || 1)
    return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t]
  }
  const [a, b] = [spot(from), spot(from + width)]
  const back = b[0] < a[0]
  const place = (d: number) => spot(back ? from + width - d : from + d)
  const letters: Lettering['letters'] = []
  const boxes: Box[] = []
  let done = badgeRoom
  let bend = 0
  let before: number | null = null
  const reach = size * 0.9
  for (const letter of text) {
    const wide = pen.width(letter, size)
    const [x, y] = place(done + wide / 2)
    const p = place(Math.max(0, done + wide / 2 - reach))
    const q = place(Math.min(width, done + wide / 2 + reach))
    const turn = Math.atan2(q[1] - p[1], q[0] - p[0])
    if (before !== null) bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(turn - before), Math.cos(turn - before))))
    before = turn
    letters.push({ letter, x, y, turn })
    boxes.push({ x: x - size * 0.45, y: y - size * 0.45, w: size * 0.9, h: size * 0.9 })
    done += wide
  }
  const start = place(badgeRoom * 0.4)
  if (badgeRoom) boxes.push({ x: start[0] - size / 2, y: start[1] - size / 2, w: size, h: size })
  return { letters, boxes, bend, start }
}

const lengths = (path: readonly Point[]) => {
  const at = [0]
  for (let i = 1; i < path.length; i++)
    at.push(at[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]))
  return at
}

/** Keep a long user label inside the sign's frame, including on a short trail near either edge. */
export function signLabel(pen: Pen, name: string, x: number, y: number, size: number, color: string) {
  const inset = 120 + pen.width(name, size) / 2
  pen.write(
    name,
    Math.max(inset, Math.min(SIGN_SIDE - inset, x)),
    Math.max(129, Math.min(SIGN_SIDE - 220, y)),
    size,
    color,
    5,
    'center',
  )
}

/** Keep the same lettering and badges for a line the reader draws on their copy. */
export function writeSketch(pen: Pen, path: Point[], name: string, color: string, rating: Rating | null) {
  if (path.length < 2) return
  const at = lengths(path)
  const length = at[at.length - 1]
  if (!length) return
  const badge = rating ? 29 : 0
  for (const size of [22, 19, 16]) {
    const from = (length - badge - pen.width(name, size)) / 2
    const fit = along(pen, name, size, path, at, from, badge)
    if (!fit || fit.bend > 0.45) continue
    pen.stroke(
      fit.letters.map(({ x, y }) => [x, y]),
      '#ffffff',
      size * 0.55,
    )
    pen.along(fit, size, color, true)
    if (rating) pen.badge(rating, ...fit.start, size)
    return
  }
  const i = at.findIndex((d) => d >= length / 2)
  const [a, b] = path[i - 1]
  const t = (length / 2 - at[i - 1]) / (at[i] - at[i - 1])
  const x = a + (path[i][0] - a) * t
  const y = b + (path[i][1] - b) * t
  signLabel(pen, name, x, y - 20, 19, color)
  if (rating) pen.badge(rating, x, y, 21)
}

function bestLettering(
  pen: Pen,
  taken: Taken,
  text: string,
  size: number,
  stretches: Point[][],
  owner: number,
  badgeRoom: number,
  avoid: Point[],
) {
  let best: { lettering: Lettering; cost: number } | null = null
  for (const path of stretches) {
    const at = lengths(path)
    const whole = at[at.length - 1]
    for (let from = 4; from < whole; from += 10) {
      const lettering = along(pen, text, size, path, at, from, badgeRoom)
      if (!lettering) break
      if (lettering.bend > 0.42) continue
      let cost = lettering.bend * 14 + Math.abs(from / whole - 0.35) * 4
      for (const box of lettering.boxes) cost += taken.cost(box, owner) * 1.2
      if (avoid.some(([x, y]) => Math.hypot(x - lettering.start[0], y - lettering.start[1]) < 420)) continue
      if (cost < (best?.cost ?? Infinity)) best = { lettering, cost }
    }
  }
  return best
}

const hardest = (hill: SkiHill, id: string): Rating | null => {
  const parts = hill.runs.find((run) => run.id === id)?.parts ?? []
  return RATINGS.map(({ id: r }) => r).reduce<Rating | null>(
    (a, r) => (parts.some((p) => p.rating === r) ? r : a),
    null,
  )
}

/** Draws the runs, lifts and boundary. What is hidden of a run is dotted, but not of one the inset shows (`elsewhere`). */
export function drawLines(
  pen: Pen,
  hill: SkiHill,
  lines: Lines,
  w: number,
  h: number,
  size: number,
  elsewhere: ReadonlySet<string> = new Set(),
  sign = false,
) {
  const width = size * 0.24
  if (lines.boundary)
    for (const part of stretchesOf(lines.boundary)) {
      pen.stroke(part, '#ffffff', width * 1.7, [], 0.75)
      pen.stroke(part, BOUNDARY_COLOR, width * 0.95, [width * 3, width * 1.8])
    }
  for (const area of hill.areas)
    if (area.kind === 'park')
      for (const ring of lines.areas[area.id] ?? []) {
        pen.fill(stretchesOf({ xy: ring })[0] ?? [], AREA_COLORS.park, 0.35)
      }
  const runs = hill.runs.flatMap((run) =>
    (lines.runs[run.id]?.parts ?? []).map((line, i) => ({
      line,
      id: run.id,
      slow: run.slow,
      park: run.park,
      rating: run.parts[i].rating,
    })),
  )
  for (const { line, slow, park } of runs)
    if (slow || (sign && park))
      for (const part of stretchesOf(line))
        pen.stroke(part, slow ? SLOW_COLOR : AREA_COLORS.park, width * 4.6, [], 0.75)
  for (const { line, rating, id } of runs)
    if (!elsewhere.has(id))
      for (const part of hiddenOf(line, w, h))
        pen.stroke(part, ratingColor(rating), width * 0.7, [width * 0.7, width * 1.5])
  for (const { line } of runs) for (const part of stretchesOf(line)) pen.stroke(part, '#ffffff', width * 1.9)
  // The harder runs last: they are the fewer.
  const order = [null, ...RATINGS.map(({ id }) => id)]
  for (const { line, rating } of [...runs].sort((a, b) => order.indexOf(a.rating) - order.indexOf(b.rating)))
    for (const part of stretchesOf(line)) pen.stroke(part, ratingColor(rating), width)
  for (const line of Object.values(lines.lifts)) {
    const parts = stretchesOf(line)
    for (const part of parts) pen.stroke(part, '#ffffff', width * 2)
    for (const part of parts) pen.stroke(part, LIFT_COLOR, width * 1.05)
    for (const end of [0, line.xy.length - 2]) {
      const [x, y] = [line.xy[end] / 10, line.xy[end + 1] / 10]
      if (!parts.flat().some(([a, b]) => Math.hypot(a - x, b - y) < 4)) continue
      const square = (half: number) => ({
        x: x - size * half,
        y: y - size * half,
        w: size * half * 2,
        h: size * half * 2,
      })
      pen.rect(square(0.36), '#ffffff')
      pen.rect(square(0.25), LIFT_COLOR)
    }
  }
}

/** Marks what the lines take of the page, each by the number of its run or lift. */
export function takeLines(taken: Taken, hill: SkiHill, lines: Lines) {
  hill.runs.forEach((run, i) =>
    lines.runs[run.id]?.parts.forEach((line) => stretchesOf(line).forEach((p) => taken.addLine(p, i + 1))),
  )
  hill.lifts.forEach((lift, i) => {
    if (lines.lifts[lift.id]) stretchesOf(lines.lifts[lift.id]).forEach((p) => taken.addLine(p, 1000 + i))
  })
}

/**
 * Writes the names of the lifts, runs and areas. Returns the runs there was no room to name. `elsewhere`: runs the inset
 * names, which are named here only where there is room to spare.
 */
export function writeNames(
  pen: Pen,
  taken: Taken,
  hill: SkiHill,
  lines: Lines,
  size: number,
  elsewhere: ReadonlySet<string> = new Set(),
  sign = false,
): string[] {
  const claim = ({ boxes }: Lettering) => boxes.forEach((box) => taken.addBox(box))
  hill.lifts.forEach((lift, i) => {
    const line = lines.lifts[lift.id]
    if (!line || !lift.name) return
    const name = lift.name.toUpperCase()
    const found =
      bestLettering(pen, taken, name, size * 1.1, stretchesOf(line), 1000 + i, 0, []) ??
      bestLettering(pen, taken, name, size * 0.85, stretchesOf(line), 1000 + i, 0, [])
    if (!found) return
    const { letters } = found.lettering
    const path = letters.map(({ x, y }): Point => [x, y])
    pen.stroke(path, '#ffffff', size * 1.85)
    pen.stroke(path, LIFT_COLOR, size * 1.5)
    pen.along(found.lettering, size * 1.05, '#ffffff', false)
    claim(found.lettering)
  })
  const missed: string[] = []
  const runs = hill.runs
    .map((run, i) => ({
      run,
      owner: i + 1,
      stretches: (lines.runs[run.id]?.parts ?? []).flatMap((line) => stretchesOf(line)),
    }))
    .map((r) => ({ ...r, long: r.stretches.reduce((m, p) => Math.max(m, lengths(p)[p.length - 1]), 0) }))
    .filter(({ long }) => long > 0)
    .sort((a, b) => a.long - b.long)
  for (const { run, owner, stretches, long } of runs) {
    const rating = hardest(hill, run.id)
    const label = run.name ?? (sign && run.park ? AREA_LABELS.park : null)
    if (!label) {
      const path = stretches.reduce((a, b) => (b.length > a.length ? b : a))
      const [x, y] = path[path.length >> 1]
      const box = { x: x - size / 2, y: y - size / 2, w: size, h: size }
      if (long > size * 3 && taken.cost(box, owner) === 0) {
        pen.badge(rating, x, y, size)
        taken.addBox(box)
      }
      continue
    }
    const name = sign ? label : label.toUpperCase()
    const written: Point[] = []
    // A long run is named again further on.
    for (let again = 0; again < Math.max(1, Math.min(4, Math.floor(long / 850))); again++) {
      const found = [1, 0.88, 0.76].reduce<{ lettering: Lettering; cost: number; size: number } | null>((best, k) => {
        if (best && best.cost < 26) return best
        const next = bestLettering(pen, taken, name, size * k, stretches, owner, size * k * 1.35, written)
        return next && next.cost + (1 - k) * 30 < (best?.cost ?? Infinity) ? { ...next, size: size * k } : best
      }, null)
      if (!found || found.cost > (elsewhere.has(run.id) ? 6 : again ? 20 : 90)) break
      const { lettering } = found
      // The line stops for its name, between the words too.
      pen.stroke(
        lettering.letters.map(({ x, y }): Point => [x, y]),
        '#ffffff',
        size * 0.5,
      )
      pen.along(lettering, found.size, ratingColor(rating), true)
      pen.badge(rating, ...lettering.start, found.size * 1.05)
      claim(lettering)
      written.push(lettering.start)
    }
    if (written.length || elsewhere.has(run.id)) continue
    // Too short or bent to carry its name: beside it, joined by a hair line.
    const path = stretches.reduce((a, b) => (b.length > a.length ? b : a))
    const small = size * 0.8
    const wide = pen.width(name, small) + small * 1.3
    const spots = [0.5, 0.25, 0.75].flatMap((t) => {
      const [x, y] = path[Math.min(path.length - 1, Math.floor(path.length * t))]
      return [14, 34, 60, 95].flatMap((d) =>
        [0, 45, 90, 135, 180, 225, 270, 315].map((turn) => {
          const [dx, dy] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
          const cx = x + dx * (d + (Math.abs(dx) * wide) / 2)
          const cy = y + dy * (d + small / 2)
          const box = { x: cx - wide / 2, y: cy - small * 0.6, w: wide, h: small * 1.2 }
          return { box, x, y, cost: taken.cost(box) * 1.5 + d / 8 }
        }),
      )
    })
    const spot = spots.reduce((a, b) => (b.cost < a.cost ? b : a))
    if (spot.cost > 45) {
      missed.push(label)
      continue
    }
    const { box } = spot
    const near: Point = [
      Math.min(box.x + box.w, Math.max(box.x, spot.x)),
      Math.min(box.y + box.h, Math.max(box.y, spot.y)),
    ]
    pen.stroke([[spot.x, spot.y], near], INK, 1.4)
    pen.write(name, box.x + small * 1.3, box.y + box.h / 2, small, ratingColor(rating), small * 0.2)
    pen.badge(rating, box.x + small * 0.5, box.y + box.h / 2, small)
    taken.addBox(box)
  }
  for (const area of hill.areas) {
    const ring = lines.areas[area.id]?.[0]
    if (!ring || !area.name) continue
    const points = stretchesOf({ xy: ring }).flat()
    const words = area.name.toUpperCase().split(' ')
    const rows = words.reduce<string[]>((all, word) => {
      const last = all[all.length - 1]
      if (last !== undefined && (last + ' ' + word).length <= 11) all[all.length - 1] = last + ' ' + word
      else all.push(word)
      return all
    }, [])
    const small = size * 0.84
    const w = Math.max(...rows.map((row) => pen.width(row, small)))
    const h = rows.length * small * 1.1
    const mid = points.reduce(([x, y], p): Point => [x + p[0] / points.length, y + p[1] / points.length], [
      0, 0,
    ] as Point)
    let best = { cost: 14, x: 0, y: 0 }
    for (const p of [mid, ...points.map((q): Point => [(q[0] + mid[0]) / 2, (q[1] + mid[1]) / 2])]) {
      const cost =
        taken.cost({ x: p[0] - w / 2 - 4, y: p[1] - h / 2 - 2, w: w + 8, h: h + 4 }) +
        Math.hypot(p[0] - mid[0], p[1] - mid[1]) / 60
      if (cost < best.cost) best = { cost, x: p[0], y: p[1] }
    }
    if (best.cost >= 14) continue
    rows.forEach((row, i) =>
      pen.write(
        row,
        best.x,
        best.y + (i - (rows.length - 1) / 2) * small * 1.1,
        small,
        '#1d3140',
        small * 0.24,
        'center',
      ),
    )
    taken.addBox({ x: best.x - w / 2, y: best.y - h / 2, w, h })
  }
  return missed
}

export interface Landmark {
  name: string
  height: number
  x: number
  y: number
}

/** Name the visible part of each road, after the runs and lift stations have had their choice of space. */
export function writeRoads(pen: Pen, taken: Taken, roads: Scenery['roads'], page: Page, rim: Path2D, size: number) {
  const written = new Set<string>()
  for (const { line, name } of roads) {
    if (!name || written.has(name)) continue
    const paths: Point[][] = []
    for (const stretch of stretchesOf(page.path(line))) {
      let inside = false
      for (const point of stretch) {
        const fits = pen.ink.isPointInPath(rim, ...point)
        if (fits && !inside) paths.push([])
        if (fits) paths[paths.length - 1].push(point)
        inside = fits
      }
    }
    const best = bestLettering(pen, taken, name, size, paths, 0, 0, [])
    if (!best || best.cost > 8) continue
    pen.along(best.lettering, size, '#575049', true)
    best.lettering.boxes.forEach((box) => taken.addBox(box))
    written.add(name)
  }
}

const metres = (m: number) => `${Math.round(m).toLocaleString('en-CA')} m`

/** Boxes with a landmark's name and height, each off to the side with a line to its place. */
export function writeCallouts(pen: Pen, taken: Taken, landmarks: readonly Landmark[], size: number) {
  for (const { name, height, x, y } of landmarks) {
    const text = `${name}  ${metres(height)}`
    const w = pen.width(text, size) + size * 1.2
    const h = size * 1.75
    let best = { cost: Infinity, box: { x: 0, y: 0, w, h } }
    for (const d of [36, 70, 120, 190, 280, 390])
      for (let turn = 0; turn < 360; turn += 15) {
        const [dx, dy] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
        const box = { x: x + dx * (d + w / 2) - w / 2, y: y + dy * (d + h / 2) - h / 2, w, h }
        const cost = taken.cost({ x: box.x - 6, y: box.y - 6, w: w + 12, h: h + 12 }) * 3 + d / 5
        if (cost < best.cost) best = { cost, box }
      }
    if (best.cost === Infinity) continue
    const { box } = best
    const to: Point = [Math.min(box.x + w, Math.max(box.x, x)), Math.min(box.y + h, Math.max(box.y, y))]
    pen.stroke([[x, y], to], '#ffffff', 5)
    pen.stroke([[x, y], to], INK, 2.4)
    pen.dot([x, y], 5, INK)
    pen.panel(box, 5, INK)
    pen.write(text, box.x + size * 0.6, box.y + h / 2 + size * 0.04, size, '#ffffff')
    taken.addBox({ x: box.x - 4, y: box.y - 4, w: w + 8, h: h + 8 })
  }
}

export const KEY_ROW = 34
type KeyEntry = { label: string; draw: (x: number, y: number) => void }
function keyEntries(pen: Pen, hill: SkiHill, sign: boolean): KeyEntry[] {
  const ratings = new Set(hill.runs.flatMap(({ parts }) => parts.map(({ rating }) => rating)))
  const line = (x: number, y: number, color: string, width = 5, dash: number[] = [], opacity = 1) =>
    pen.stroke(
      [
        [x, y],
        [x + 48, y],
      ],
      color,
      width,
      dash,
      opacity,
    )
  const run = (rating: Rating | null, label: string): KeyEntry => ({
    label,
    draw: (x, y) => {
      line(x, y, rating ? ratingColor(rating) : UNRATED_COLOR)
      pen.badge(rating, x + 24, y, 20)
    },
  })
  return [
    ...RATINGS.filter(({ id }) => ratings.has(id)).map(({ id, label }) => run(id, label)),
    ...(ratings.has(null) ? [run(null, 'Not rated')] : []),
    ...(hill.lifts.length ? [{ label: 'Lift', draw: (x: number, y: number) => line(x, y, LIFT_COLOR) }] : []),
    ...(!hill.boundary.length || (hill.approximateExtent && !sign)
      ? []
      : [
          {
            label: hill.approximateExtent ? 'Approximate model extent' : 'Ski area boundary',
            draw: (x: number, y: number) => line(x, y, BOUNDARY_COLOR, 4, [12, 7]),
          },
        ]),
    ...(hill.runs.some(({ slow }) => slow)
      ? [{ label: 'Slow zone', draw: (x: number, y: number) => line(x, y, SLOW_COLOR, 18) }]
      : []),
    ...(hill.areas.some(({ kind }) => kind === 'park') || (sign && hill.runs.some((run) => run.park))
      ? [{ label: AREA_LABELS.park, draw: (x: number, y: number) => line(x, y, AREA_COLORS.park, 18, [], 0.5) }]
      : []),
    { label: 'Behind the ridge', draw: (x, y) => line(x, y, '#475569', 4, [4, 8]) },
  ]
}
export const keyHeight = (pen: Pen, hill: SkiHill, sign = false) =>
  Math.ceil(keyEntries(pen, hill, sign).length / 2) * KEY_ROW + (sign ? 82 : 36)

export function drawKey(pen: Pen, hill: SkiHill, box: Box, sign = false) {
  const entries = keyEntries(pen, hill, sign)
  if (sign) pen.write('LEGEND', box.x + box.w / 2, box.y + 34, 28, INK, 0, 'center')
  const rows = Math.ceil(entries.length / 2)
  entries.forEach(({ label, draw }, i) => {
    const x = box.x + 26 + Math.floor(i / rows) * (box.w / 2 - 6)
    const y = box.y + (sign ? 64 : 18) + ((i % rows) + 0.5) * KEY_ROW
    draw(x, y)
    pen.write(label, x + 62, y + 1, 20, INK)
  })
}
