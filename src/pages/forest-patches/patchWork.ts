/**
 * Finds which shapes stand near each other, and keeps what was already worked out about them.
 *
 * A reporting unit holds thousands of openings, and a projection asks for its patches once a period and
 * schedule. Between two of those asks only a few openings come or go, so a group of openings joined
 * before is joined the same way again. Nothing here changes how patches are formed: it only leaves out
 * pairs whose boxes are too far apart to matter, and work already done on the same shapes.
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import type { MultiPolygon, Polygon } from 'geojson'
import IndexedFacetDistance from 'jsts/org/locationtech/jts/operation/distance/IndexedFacetDistance.js'
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'

/** Metres a side. An opening is a few hundred metres across. */
const CELL = 2000

/** An outline's own mark: its size and a hash of its corners to the centimetre. Two copies share it. */
export function outlinePrint({ type, coordinates }: Polygon | MultiPolygon) {
  let a = 2166136261
  let b = 5381
  let n = 0
  for (const polygon of type === 'Polygon' ? [coordinates] : coordinates)
    for (const ring of polygon) {
      n++
      let [pi, pj] = [NaN, NaN]
      for (const [x, y] of ring) {
        const [i, j] = [Math.round(x * 1e7) | 0, Math.round(y * 1e7) | 0]
        // A corner on the one before it says nothing, and a file leaves it out.
        if (i === pi && j === pj) continue
        ;[pi, pj] = [i, j]
        a = Math.imul(a ^ i, 16777619)
        a = Math.imul(a ^ j, 16777619)
        b = (Math.imul(b, 33) ^ (i + (j << 7))) | 0
        n++
      }
    }
  return n.toString(36) + '.' + (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36)
}

type Box = { x0: number; y0: number; x1: number; y1: number }
const boxOf = (g: Geometry): Box => {
  const e = g.getEnvelopeInternal()
  return { x0: e.getMinX(), y0: e.getMinY(), x1: e.getMaxX(), y1: e.getMaxY() }
}

/** For each shape, the later question "whose box is within `reach` of this one", in the shapes' own order. */
export function boxIndex(shapes: readonly Geometry[], reach: number) {
  const boxes = shapes.map(boxOf)
  const cells = new Map<string, number[]>()
  const over = (b: Box, pad: number, visit: (key: string) => void) => {
    for (let x = Math.floor((b.x0 - pad) / CELL); x <= Math.floor((b.x1 + pad) / CELL); x++)
      for (let y = Math.floor((b.y0 - pad) / CELL); y <= Math.floor((b.y1 + pad) / CELL); y++) visit(x + ':' + y)
  }
  boxes.forEach((b, i) =>
    over(b, 0, (key) => {
      const cell = cells.get(key)
      if (cell) cell.push(i)
      else cells.set(key, [i])
    }),
  )
  return (i: number) => {
    const b = boxes[i]
    const found = new Set<number>()
    over(b, reach, (key) => {
      for (const j of cells.get(key) ?? []) {
        if (j === i || found.has(j)) continue
        const c = boxes[j]
        const dx = Math.max(b.x0 - c.x1, c.x0 - b.x1, 0)
        const dy = Math.max(b.y0 - c.y1, c.y0 - b.y1, 0)
        if (dx * dx + dy * dy <= reach * reach) found.add(j)
      }
    })
    return [...found].sort((x, y) => x - y)
  }
}

/** Years times schedules, for a few plans' worth. */
const MOST_RECENT = 200

/** 64 bits of a text, as two halves: enough that no two groups in a unit share one. */
function mark(text: string) {
  let a = 2166136261
  let b = 5381
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 16777619)
    b = (Math.imul(b, 33) + c) | 0
  }
  return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36)
}

/**
 * The work kept between one projection's periods and schedules, and between one projection and the next
 * in a worker that stays. Every shape has a name made of what it came from: an outline's own mark, or the
 * step that made it and the names that went in. So the same step on the same outlines is known again, in
 * another copy of the plan or in a file made elsewhere (`workFile.ts`).
 */
export class PatchWork {
  private names = new WeakMap<Geometry, string>()
  private unnamed = 0
  private outlines = new Map<string, Geometry>()
  private made = new Map<string, Geometry[]>()
  private facets = new WeakMap<Geometry, IndexedFacetDistance>()
  private pairs = new Map<string, boolean>()
  private answers = new Map<string, unknown>()
  private kept = new WeakMap<object, Map<string, unknown>>()
  /** Told of every step worked out here, to write it down. */
  onMade?: (key: string, shapes: Geometry[], from: readonly Geometry[]) => void

  constructor(private readonly known?: (key: string) => Geometry[] | undefined) {}

  private name(shape: Geometry) {
    let name = this.names.get(shape)
    if (!name) this.names.set(shape, (name = '?' + this.unnamed++))
    return name
  }

  /** How much is kept, for a worker that stays to start again before it grows too large. */
  get size() {
    return this.made.size
  }

  /** An outline read into a shape once, however many copies of it come back. */
  outline(from: Polygon | MultiPolygon, read: () => Geometry): Geometry {
    const name = outlinePrint(from)
    let shape = this.outlines.get(name)
    if (!shape) {
      this.outlines.set(name, (shape = read()))
      this.names.set(shape, name)
    }
    return shape
  }

  /** The shapes a step makes of others: `make()` the first time, and the same shapes after that. */
  step(purpose: string, from: readonly Geometry[], make: () => Geometry[]): Geometry[] {
    const names = from.map((g) => this.name(g)).sort()
    const key = mark(purpose + ' ' + names.join(' '))
    let shapes = this.made.get(key)
    if (!shapes) {
      shapes = this.known?.(key)
      if (!shapes) {
        shapes = make()
        this.onMade?.(key, shapes, from)
      }
      shapes.forEach((shape, i) => this.names.set(shape, key + '#' + i))
      this.made.set(key, shapes)
    }
    return shapes
  }

  /** One year's answer about these shapes in this order, kept while it is among the last ones asked for. */
  recent<T>(purpose: string, from: readonly Geometry[], make: () => T): T {
    const key = mark(purpose + ' ' + from.map((g) => this.name(g)).join(' '))
    const answer = this.answers.has(key) ? (this.answers.get(key) as T) : make()
    // Asked again, it goes to the back of the queue.
    this.answers.delete(key)
    this.answers.set(key, answer)
    if (this.answers.size > MOST_RECENT) this.answers.delete(this.answers.keys().next().value!)
    return answer
  }

  /** `make()` the first time it is asked about this object for this purpose, and its answer after that. */
  once<T>(purpose: string, about: object, make: () => T): T {
    let answers = this.kept.get(about)
    if (!answers) this.kept.set(about, (answers = new Map()))
    if (!answers.has(purpose)) answers.set(purpose, make())
    return answers.get(purpose) as T
  }

  private boundary(a: Geometry) {
    let facets = this.facets.get(a)
    if (!facets) this.facets.set(a, (facets = new IndexedFacetDistance(a)))
    return facets
  }

  /** Whether two shapes' boundaries meet anywhere. */
  touches(a: Geometry, b: Geometry) {
    return this.boundary(a).isWithinDistance(b, 0)
  }

  /** Whether two shapes touch, overlap or stand within `limit` metres of each other. */
  near(a: Geometry, b: Geometry, limit: number) {
    const [i, j] = [this.name(a), this.name(b)]
    const key = limit + ' ' + (i < j ? i + ' ' + j : j + ' ' + i)
    const answered = this.pairs.get(key)
    if (answered !== undefined) return answered
    // The boundaries are compared first. A shape inside another's hole or body has no boundary near it,
    // so the interiors are checked too.
    const near = this.boundary(a).isWithinDistance(b, limit) || RelateOp.intersects(a, b)
    this.pairs.set(key, near)
    return near
  }
}
