import { alongPath, type Pixel } from '../lib/transitiveBundling'

export interface Box extends Pixel {
  w: number
  h: number
}

interface Line {
  id: string
  points: Pixel[]
  lengths: number[]
  length: number
}

export interface ShieldPlacement {
  anchors: { id: string; point: Pixel; side: Pixel }[]
  search: 'track' | 'fill' | 'settled'
}

interface Shield {
  id: string
  point: Pixel
  box: Box
}

interface Segment {
  lineIndex: number
  index: number
  id: string
  a: Pixel
  b: Pixel
  dx: number
  dy: number
  length: number
}

function nearestOffset(p: Pixel, { a, dx, dy, length }: Segment) {
  const x = p.x - a.x,
    y = p.y - a.y
  const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (length * length)))
  return { u: dx * t - x, v: dy * t - y, t }
}

export const intersects = (a: Box, b: Box, gap: number) =>
  Math.abs(a.x - b.x) <= (a.w + b.w) / 2 + gap && Math.abs(a.y - b.y) <= (a.h + b.h) / 2 + gap

// Web works in screen pixels. Field works in global pixels, so allocate
// only the strips that a route actually reaches, even on the regional map.
export function routeIndex(lines: Pick<Line, 'id' | 'points'>[], width: number, height: number, stroke: number) {
  // Horizontal strips let us reuse the same small set of segments for
  // nearby trials, including the ones for long multi-word stop names.
  // The largest label is a two-row exchange name (34 px tall).
  const margin = 17 + stroke / 2 + 3
  const strips = new Map<number, Segment[]>()
  const lastStrip = Math.floor(height / 48)
  const strip = (y: number) => Math.min(lastStrip, Math.max(0, Math.floor(y / 48)))
  for (const [lineIndex, { id, points }] of lines.entries()) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      if (
        Math.max(a.x, b.x) < -30 ||
        Math.min(a.x, b.x) > width + 30 ||
        Math.max(a.y, b.y) < -30 ||
        Math.min(a.y, b.y) > height + 30
      )
        continue
      const dx = b.x - a.x,
        dy = b.y - a.y
      const length = Math.hypot(dx, dy)
      if (!length) continue
      const segment = { id, a, b, dx, dy, length, lineIndex, index: i - 1 }
      const last = strip(Math.max(a.y, b.y) + margin)
      for (let k = strip(Math.min(a.y, b.y) - margin); k <= last; k++) {
        const bucket = strips.get(k)
        if (bucket) bucket.push(segment)
        else strips.set(k, [segment])
      }
    }
  }

  const nearby = (y: number) => strips.get(strip(y)) ?? []

  // Stop coordinates are geographic, even while the diagram is simplified.
  // A crossing with an unrelated service does not put the stop on its line.
  function onRoute(p: Pixel, routes: string[], radius: number) {
    const limit = stroke / 2 + radius
    for (const segment of nearby(p.y)) {
      if (routes.length && !routes.includes(segment.id)) continue
      const { u, v } = nearestOffset(p, segment)
      if (u * u + v * v <= limit * limit) return true
    }
    return false
  }

  return { nearby, onRoute }
}

// A label can straddle a long stroke without enclosing a single vertex.
// Test both box axes and the segment normal, allowing for the stroke's halo.
export function labelSpace(lines: Line[], width: number, height: number, stroke: number) {
  const { nearby, onRoute } = routeIndex(lines, width, height, stroke)
  function clear(box: Box) {
    const w = box.w / 2 + stroke / 2 + 3,
      h = box.h / 2 + stroke / 2 + 3
    for (const { a, b, dx, dy } of nearby(box.y)) {
      if (
        Math.min(a.x, b.x) > box.x + w ||
        Math.max(a.x, b.x) < box.x - w ||
        Math.min(a.y, b.y) > box.y + h ||
        Math.max(a.y, b.y) < box.y - h
      )
        continue
      if (Math.abs((box.x - a.x) * dy - (box.y - a.y) * dx) <= w * Math.abs(dy) + h * Math.abs(dx)) return false
    }
    return true
  }

  // Keep the number beside the outside of a bundle. A perpendicular street,
  // a ramp or a sharp bend inside the anchor's footprint rules it out.
  function sides(p: Pixel, nx: number, ny: number) {
    let left = 0,
      right = 0
    for (const segment of nearby(p.y)) {
      const { a, b, dx, dy, length } = segment
      if (
        Math.min(a.x, b.x) > p.x + 20 ||
        Math.max(a.x, b.x) < p.x - 20 ||
        Math.min(a.y, b.y) > p.y + 20 ||
        Math.max(a.y, b.y) < p.y - 20
      )
        continue
      const { u, v } = nearestOffset(p, segment)
      if (u * u + v * v > 18 * 18) continue
      if (Math.abs(dx * nx + dy * ny) > length * 0.4) return []
      const offset = u * nx + v * ny
      if (Math.abs(offset) > stroke * 2.6 || Math.abs(v * nx - u * ny) > 5) continue
      left = Math.max(left, -offset)
      right = Math.max(right, offset)
    }
    return [
      { sign: -1, offset: left },
      { sign: 1, offset: right },
    ]
  }

  function shields(
    focus: string | null,
    measure: (id: string) => number,
    fits: (box: Box, gap: number) => boolean,
    placement?: ShieldPlacement,
  ) {
    const result: Shield[] = []
    const repeat = width < 560 ? Infinity : Math.max(450, Math.min(width, height) * 0.75)
    const room = (id: string, box: Box, gap: number) =>
      !result.some((item) =>
        item.id === id ? Math.hypot(item.box.x - box.x, item.box.y - box.y) < repeat : intersects(item.box, box, gap),
      )

    interface Choice extends Shield {
      cost: number
    }
    const choices = new Map<string, Choice[]>()
    // Use the same tangent and clearance checks for old and new numbers.
    // The side is a second projected point, so reversing a path's vertex
    // order (or rotating the map) cannot flip the badge across the street.
    function tryAt({ id, points, lengths, length }: Line, at: number, point: Pixel, w: number, side?: Pixel) {
      const a = alongPath(points, lengths, at - 20),
        b = alongPath(points, lengths, at + 20)
      const chord = Math.hypot(a.x - b.x, a.y - b.y)
      if (chord < 39.5) return
      const nx = (a.y - b.y) / chord,
        ny = (b.x - a.x) / chord
      const h = 18
      const gap = stroke / 2 + 4.75
      const radius = Math.abs(nx) * (w / 2 + gap) + Math.abs(ny) * (h / 2 + gap)
      for (const { sign, offset } of sides(point, nx, ny)) {
        if (side && sign * (nx * (side.x - point.x) + ny * (side.y - point.y)) <= 0) continue
        const d = (radius + offset) * sign
        const box = { x: point.x + nx * d, y: point.y + ny * d, w, h }
        if (!clear(box) || !fits(box, side ? 3 : 5)) continue
        if (side) {
          if (room(id, box, 8)) result.push({ id, point, box })
          return
        }
        // Prefer the middle of a longer straight run over a spot that
        // barely fits between two bends.
        const reach = Math.min(44, at, length - at)
        const before = alongPath(points, lengths, at - reach)
        const after = alongPath(points, lengths, at + reach)
        const bend = Math.min(5, 2 * reach - Math.hypot(after.x - before.x, after.y - before.y))
        // A badge at the very edge would immediately leave the viewport
        // on the next zoom tick. Prefer an equally clear spot farther in.
        const inset = Math.min(box.x, box.y, width - box.x, height - box.y)
        const edge = Math.max(0, 1 - inset / (Math.min(width, height) * 0.22))
        const cost = offset * 3 + bend + (40 - chord) * 5 + 80 / Math.min(at, length - at) + 8 * edge ** 2
        const options = choices.get(id) ?? []
        options.push({ id, box, point, cost: Math.round(cost * 1000) })
        choices.set(id, options)
      }
    }

    // Lane offsets are in pixels, and the diagram morphs into streets.
    // Snap a projected anchor back onto its own lane within a small radius.
    const blocked = new Set<string>()
    for (const { id, point, side } of placement?.anchors ?? []) {
      if (focus && id !== focus) continue
      let best: Line | undefined
      let distance = 12 ** 2
      let at = 0
      for (const segment of nearby(point.y)) {
        if (segment.id !== id) continue
        const { u, v, t } = nearestOffset(point, segment)
        const d = u * u + v * v
        if (d >= distance) continue
        distance = d
        best = lines[segment.lineIndex]
        at = best.lengths[segment.index] + t * segment.length
      }
      const count = result.length
      if (best) {
        const w = measure(id)
        // A small nudge along the same road can clear a newly visible stop.
        // Don't chase an anchor that has already reached the screen edge.
        const inset = Math.min(point.x, point.y, width - point.x, height - point.y)
        for (const shift of [0, -6, 6]) {
          if (shift && inset < 30) break
          const sample = at + shift
          if (sample < 20 || best.length - sample < 20) continue
          tryAt(best, sample, alongPath(best.points, best.lengths, sample), w, side)
          if (result.length > count) break
        }
      }
      // While moving, never swap a visible number for one across town
      // in the same frame. Reconsider the route at the next search.
      if (
        placement?.search === 'fill' &&
        result.length === count &&
        side.x >= 0 &&
        side.x <= width &&
        side.y >= 0 &&
        side.y <= height
      )
        blocked.add(id)
    }
    if (placement?.search === 'track') return result

    for (const line of lines) {
      const { id, points, lengths, length } = line
      if (length < 40 || blocked.has(id) || (focus && id !== focus)) continue
      const w = measure(id)
      // Sample by arc length, including on streets drawn with many short
      // segments. In a straight section the chord and arc have equal length.
      const steps = Math.floor((length / 2 - 20) / 21)
      for (let i = -steps; i <= steps; i++) {
        const at = length / 2 + i * 21
        const p = alongPath(points, lengths, at)
        // A long regional path can be millions of pixels at street zoom.
        // No point closer along that path than the frame edge can be visible.
        const outside = Math.max(-p.x, -p.y, p.x - width, p.y - height)
        if (outside > 0) {
          i += Math.ceil(outside / 21) - 1
          continue
        }
        tryAt(line, at, p, w)
      }
    }

    // Serve the routes with the fewest open spaces first. One number per
    // service in a neighbourhood, with sparse repeats on long corridors.
    const ordered = [...choices].sort((a, b) => a[1].length - b[1].length)
    for (const pass of [0, 1]) {
      if (pass && width < 560) break
      for (const [id, options] of ordered) {
        if (!pass) {
          options.sort((a, b) => a.cost - b.cost)
          if (result.some((item) => item.id === id)) continue
        }
        for (const { box, point } of options) {
          if (!room(id, box, pass ? 24 : 10)) continue
          result.push({ id, box, point })
          if (!pass) break
        }
      }
    }
    return result
  }

  return { clear, shields, onRoute }
}
