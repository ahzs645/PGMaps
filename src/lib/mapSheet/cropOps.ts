/**
 * Cuts a sheet's drawing at its clips, so that the file needs none: some programs that place an SVG leave its clip
 * paths out and draw what they should hide. Areas and lines are cut where they cross the edge. A text that crosses it
 * is left out, as half a word says nothing. A clip stays when something in it cannot be cut here (a picture, a curve,
 * a symbol, or an area in a clip that is no upright rectangle). No DOM or network access.
 */
import { boundsOf, rectRing, type DrawOp, type Point } from './drawOps'
import { textWidth } from './textMetrics'

type Box = NonNullable<ReturnType<typeof boundsOf>>
interface Clip {
  rings: Point[][]
  /** The rings' box, when that is all they are. */
  box: Box | null
}

/** How far over the edge something may lie and still count as inside, points. */
const SLACK = 0.01
const CIRCLE_SIDES = 48

const within = (inner: Box, outer: Box, slack = SLACK) =>
  inner.x >= outer.x - slack &&
  inner.y >= outer.y - slack &&
  inner.x + inner.w <= outer.x + outer.w + slack &&
  inner.y + inner.h <= outer.y + outer.h + slack

function readClip(parts: Point[][]): Clip {
  const box = boundsOf(parts)
  const ring = parts.length === 1 ? parts[0] : []
  const upright =
    box !== null &&
    ring.length === 4 &&
    ring.every(([x, y], i) => {
      const [nx, ny] = ring[(i + 1) % 4]
      return (x === nx) !== (y === ny)
    })
  return { rings: parts, box: upright ? box : null }
}

/** Even-odd, as the sheet's own clips are. */
function isInside([x, y]: Point, rings: readonly Point[][]): boolean {
  let inside = false
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i]
      const [bx, by] = ring[j]
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
    }
  return inside
}

/** The pieces of a line inside the rings. A closed line gives open pieces, joined over its first point. */
export function cutLine(line: readonly Point[], rings: readonly Point[][], closed = false): Point[][] {
  const points = closed && line.length ? [...line, line[0]] : line
  const pieces: Point[][] = []
  let piece: Point[] | undefined
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]
    const dx = points[i][0] - ax
    const dy = points[i][1] - ay
    const stops = [0, 1]
    for (const ring of rings)
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
        const [cx, cy] = ring[j]
        const ex = ring[k][0] - cx
        const ey = ring[k][1] - cy
        const cross = dx * ey - dy * ex
        if (!cross) continue
        const t = ((cx - ax) * ey - (cy - ay) * ex) / cross
        const u = ((cx - ax) * dy - (cy - ay) * dx) / cross
        if (t > 0 && t < 1 && u >= 0 && u <= 1) stops.push(t)
      }
    stops.sort((a, b) => a - b)
    const at = (t: number): Point => (t === 0 ? points[i - 1] : t === 1 ? points[i] : [ax + dx * t, ay + dy * t])
    for (let s = 1; s < stops.length; s++) {
      if (stops[s] === stops[s - 1]) continue
      if (!isInside(at((stops[s] + stops[s - 1]) / 2), rings)) {
        piece = undefined
        continue
      }
      if (!piece) pieces.push((piece = [at(stops[s - 1])]))
      piece.push(at(stops[s]))
    }
  }
  const [first] = pieces
  const last = pieces[pieces.length - 1]
  if (closed && pieces.length > 1 && first[0] === points[0] && last[last.length - 1] === points[0])
    pieces.splice(0, 1, [...pieces.pop()!, ...first.slice(1)])
  return pieces
}

/** A ring cut to a box, side by side (Sutherland and Hodgman). Pieces stay joined along the box's edge. */
export function cutRing(ring: readonly Point[], box: Box): Point[] {
  const sides: [axis: 0 | 1, limit: number, sign: 1 | -1][] = [
    [0, box.x, 1],
    [0, box.x + box.w, -1],
    [1, box.y, 1],
    [1, box.y + box.h, -1],
  ]
  let points = [...ring]
  for (const [axis, limit, sign] of sides) {
    const kept: Point[] = []
    points.forEach((b, i) => {
      const a = points[(i || points.length) - 1]
      const aIn = (a[axis] - limit) * sign >= 0
      const bIn = (b[axis] - limit) * sign >= 0
      if (aIn !== bIn) {
        const t = (limit - a[axis]) / (b[axis] - a[axis])
        const other = a[1 - axis] + (b[1 - axis] - a[1 - axis]) * t
        kept.push(axis === 0 ? [limit, other] : [other, limit])
      }
      if (bIn) kept.push(b)
    })
    points = kept
  }
  return points.length > 2 ? points : []
}

type PathOp = Extract<DrawOp, { op: 'path' }>

function cutPath(op: PathOp, clip: Clip): DrawOp[] | null {
  const bounds = boundsOf(op.parts)
  if (!bounds) return []
  if (clip.box && within(bounds, clip.box)) return [op]
  const { fill, fillOpacity, stroke, parts, closed } = op
  if (fill && !clip.box) return null
  const cut: DrawOp[] = []
  if (fill && clip.box) {
    const box = clip.box
    const rings = parts.map((part) => cutRing(part, box)).filter((ring) => ring.length)
    if (rings.length) cut.push({ op: 'path', parts: rings, closed: true, fill, fillOpacity })
  }
  if (stroke) {
    const lines = parts.flatMap((part) => cutLine(part, clip.rings, closed))
    // A round end would stand out over the edge. Dots are nothing but their round ends.
    const cap = stroke.dash?.[0] === 0 ? stroke.cap : 'butt'
    if (lines.length) cut.push({ op: 'path', parts: lines, closed: false, stroke: { ...stroke, cap } })
  }
  return cut
}

function textCorners(op: Extract<DrawOp, { op: 'text' }>): Point[] {
  const w = textWidth(op.text, op.size, op.style, op.family)
  const left = op.align === 'center' ? -w / 2 : op.align === 'right' ? -w : 0
  const top = op.size * (op.baseline === 'middle' ? -0.36 : -0.72)
  const a = ((op.angle ?? 0) * Math.PI) / 180
  return rectRing(left, top, w, op.size * 0.72).map(([x, y]) => [
    op.x + x * Math.cos(a) + y * Math.sin(a),
    op.y - x * Math.sin(a) + y * Math.cos(a),
  ])
}

/** What is left of one operation, or null when it cannot be cut. */
function cut(op: DrawOp, clip: Clip): DrawOp[] | null {
  switch (op.op) {
    case 'path':
      return cutPath(op, clip)
    case 'rect': {
      if (clip.box && within(op, clip.box)) return [op]
      const { x, y, w, h, fill, fillOpacity, stroke } = op
      return cutPath({ op: 'path', parts: [rectRing(x, y, w, h)], closed: true, fill, fillOpacity, stroke }, clip)
    }
    case 'circle': {
      const { x, y, r, fill, stroke } = op
      if (clip.box && within({ x: x - r, y: y - r, w: 2 * r, h: 2 * r }, clip.box)) return [op]
      const ring = Array.from({ length: CIRCLE_SIDES }, (_, i): Point => {
        const a = (i * 2 * Math.PI) / CIRCLE_SIDES
        return [x + r * Math.cos(a), y + r * Math.sin(a)]
      })
      return cutPath({ op: 'path', parts: [ring], closed: true, fill, stroke }, clip)
    }
    case 'text':
      return textCorners(op).every((corner) => isInside(corner, clip.rings)) ? [op] : []
    // A symbol only defines one: `use` draws it.
    case 'symbol':
    case 'group':
    case 'endGroup':
      return [op]
    default:
      return null
  }
}

/** The drawing cut at its clips, as they show it. */
export function cropOps(ops: readonly DrawOp[]): DrawOp[] {
  const drawn: DrawOp[] = []
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    if (op.op !== 'clip') {
      drawn.push(op)
      continue
    }
    const from = i + 1
    for (let depth = 1; depth && ++i < ops.length; ) {
      const { op: kind } = ops[i]
      if (kind === 'clip') depth++
      else if (kind === 'restore') depth--
    }
    const inner = cropOps(ops.slice(from, i))
    const clip = readClip(op.parts)
    // A clip that had to stay inside this one is not cut either.
    const pieces = inner.map((each) => cut(each, clip))
    if (pieces.some((piece) => !piece)) drawn.push(op, ...inner, { op: 'restore' })
    else for (const piece of pieces) drawn.push(...(piece as DrawOp[]))
  }
  return drawn
}
