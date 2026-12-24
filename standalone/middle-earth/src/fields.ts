import { sample } from './surveyGrid'
import type { Area, Box, Point } from './model'
import { smooth } from './surveyText'

type Inside = (x: number, y: number) => boolean
type Brush = OffscreenCanvasRenderingContext2D

function between(a: Point, b: Point, fraction: number): Point {
  return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]
}

// A new subdivision comes in when a parcel would exceed 48 CSS pixels.
// Fade in over the last fraction of the zoom interval, including at 96×.
export function fieldLevels(z: number) {
  const level = Math.min(5, Math.max(0, Math.floor(Math.log2(z / 3) + 1e-8)))
  const threshold = 6 * 2 ** level
  const fade = level === 5 ? 0 : smooth(0.98 * threshold, threshold, z)
  return fade
    ? [
        { level, alpha: 1 - fade },
        { level: level + 1, alpha: fade },
      ]
    : [{ level, alpha: 1 }]
}

export function parcelGrid(area: Area, bounds: Box, inside: Inside, clearings: Inside[]) {
  const { id, density = 1 } = area
  const key = id.length * 7919 + id.charCodeAt(0) + id.charCodeAt(id.length - 1) * 131
  const seed = sample(key, Math.round(bounds[0] * 10), Math.round(bounds[1] * 10))
  const water = new Set(area.fieldWater)
  const roll = (level: number, x: number, y: number, choice: number) =>
    (sample(choice + 4099 * level, x, y + seed) & 65535) / 65536
  const rotation = 0.7 * (roll(0, 1, 2, 9) - 0.5)
  const sin = Math.sin(rotation)
  const cos = Math.cos(rotation)
  const left = bounds[0] - 8 * roll(0, 3, 4, 9)
  const top = bounds[1] - 8 * roll(0, 5, 6, 9)

  // Work in the patch's own rotated grid. Each shared corner is computed
  // once per draw. Its parent and all its descendants share the same point.
  function grid(level: number, crop: Box) {
    const span = 8 / 2 ** level
    const corners = Array.from({ length: level + 1 }, () => new Map<number, Point>())
    function corner(x: number, y: number, depth = level): Point {
      const code = x * 65536 + y
      const found = corners[depth].get(code)
      if (found) return found
      let point: Point
      if (depth === 0) {
        const u = x * 8 + 4 * roll(0, x, y, 1) - 2
        const v = y * 8 + 4 * roll(0, x, y, 2) - 2
        point = [left + cos * u - sin * v, top + sin * u + cos * v]
      } else {
        const i = x >> 1
        const j = y >> 1
        const along = 0.38 + 0.24 * roll(depth, x, y, 3)
        const down = x & 1 ? 0.38 + 0.24 * roll(depth, x, y, 4) : along
        // Not a function declaration: the bundled worker is a classic script,
        // where one in a block also declares a variable for the whole of
        // corner(). Minified to the same letter as "corners", it hid that map
        // and stopped the terrain at the first field drawn past 6×.
        const row = (r: number) => {
          const start = corner(i, r, depth - 1)
          return x & 1 ? between(start, corner(i + 1, r, depth - 1), along) : start
        }
        point = y & 1 ? between(row(j), row(j + 1), down) : row(j)
      }
      corners[depth].set(code, point)
      return point
    }

    // For even grid lines the decision to draw a boundary was made by
    // an ancestor. Odd lines belong to one of the two new divisions.
    function divided(x: number, y: number, vertical: boolean) {
      let depth = level
      while (depth && !((vertical ? x : y) & 1)) {
        depth--
        x >>= 1
        y >>= 1
      }
      if (!depth) return true
      const p = roll(depth, x >> 1, y >> 1, 5)
      const skip = depth < 3 ? 0.34 : 0.5
      if (p < skip) return false
      const axis = (p - skip) / (1 - skip)
      return axis >= 0.44 || (vertical ? axis < 0.22 : axis >= 0.22)
    }

    const cells = new Map<number, boolean>()
    function active(x: number, y: number) {
      const code = x * 65536 + y
      const found = cells.get(code)
      if (found !== undefined) return found
      const [u, v] = between(corner(x, y), corner(x + 1, y + 1), 0.5)
      // Density applies to the original eight-unit parcel, never to each
      // smaller division. This retains uncultivated stretches at every zoom.
      const planted =
        (density === 1 || roll(0, x >> level, y >> level, 11) < density) &&
        inside(u, v) &&
        !water.has(Math.floor(v) * 2048 + Math.floor(u)) &&
        !clearings.some((empty) => empty(u, v))
      cells.set(code, planted)
      return planted
    }

    // Project the visible rectangle into the grid. Leave one extra row
    // and column at the rim for fences whose neighbours lie off screen.
    const cols: number[] = []
    const rows: number[] = []
    for (const x of [Math.max(bounds[0], crop[0]), Math.min(bounds[2], crop[2])]) {
      for (const y of [Math.max(bounds[1], crop[1]), Math.min(bounds[3], crop[3])]) {
        cols.push(((x - left) * cos + (y - top) * sin) / span)
        rows.push(((y - top) * cos - (x - left) * sin) / span)
      }
    }
    const extent: Box = [
      Math.floor(Math.min(...cols)) - 1,
      Math.floor(Math.min(...rows)) - 1,
      Math.ceil(Math.max(...cols)) + 1,
      Math.ceil(Math.max(...rows)) + 1,
    ]
    return { extent, active, divided, corner }
  }

  function draw(c: Brush, crop: Box, z: number, ink: string) {
    const weight = c.globalAlpha
    c.fillStyle = c.strokeStyle = ink
    for (const { level, alpha } of fieldLevels(z)) {
      const {
        extent: [x0, y0, x1, y1],
        active,
        divided,
        corner,
      } = grid(level, crop)
      const furrows = new Path2D()
      const fences = new Path2D()
      const posts = new Path2D()
      const fence = (a: Point, b: Point, bits: number) => {
        const dx = b[0] - a[0],
          dy = b[1] - a[1]
        const bend = ((bits & 255) / 255 - 0.5) * 0.06
        const mid: Point = [a[0] + dx / 2 - dy * bend, a[1] + dy / 2 + dx * bend]
        fences.moveTo(...a)
        fences.quadraticCurveTo(...mid, ...b)
        if (Math.hypot(dx, dy) * z <= 26) return
        const count = 2 - ((bits >>> 8) & 3)
        for (let i = 0; i < count; i++) {
          const t = 0.2 + (0.6 * ((bits >>> (12 + i * 6)) & 63)) / 63
          const [x, y] = between(between(a, mid, t), between(mid, b, t), t)
          posts.moveTo(x + 1.15 / z, y)
          posts.arc(x, y, 1.15 / z, 0, Math.PI * 2)
        }
      }
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const planted = active(x, y)
          // Give every shared fence a single owner, also at the outside edge.
          if ((planted || active(x - 1, y)) && divided(x, y, true))
            fence(corner(x, y), corner(x, y + 1), sample(seed, 2 * x + level * 977, y))
          if ((planted || active(x, y - 1)) && divided(x, y, false))
            fence(corner(x, y), corner(x + 1, y), sample(seed + 1, x + level * 977, 2 * y))
          if (!planted || roll(level, x, y, 12) >= 0.26) continue
          const horizontal = roll(level, x, y, 13) < 0.5
          const count = roll(level, x, y, 14) < 0.5 ? 4 : 3
          const right = corner(x + 1, y)
          const below = corner(x, y + 1)
          for (let i = 1; i <= count; i++) {
            const t = 0.12 + (0.76 * i) / (count + 1)
            const a = between(corner(x, y), horizontal ? below : right, t)
            const b = between(horizontal ? right : below, corner(x + 1, y + 1), t)
            furrows.moveTo(...between(a, b, 0.14))
            furrows.lineTo(...between(a, b, 0.86))
          }
        }
      }
      c.globalAlpha = weight * alpha * 0.32
      c.lineWidth = 0.7 / z
      c.stroke(furrows)
      c.globalAlpha = weight * alpha * 0.62
      c.lineWidth = 1.15 / z
      c.stroke(fences)
      c.globalAlpha = weight * alpha * 0.7
      c.fill(posts)
    }
    c.globalAlpha = weight
  }
  return { grid, draw }
}
