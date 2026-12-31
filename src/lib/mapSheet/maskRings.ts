import { gridContours } from './contours'
import type { Point } from './drawOps'

function simplifyOpen(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = points[a],
      [bx, by] = points[b]
    const dx = bx - ax,
      dy = by - ay,
      length = Math.hypot(dx, dy) || 1
    let worst = -1,
      at = -1
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((points[i][0] - ax) * dy - (points[i][1] - ay) * dx) / length
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (worst > tolerance) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  return points.filter((_, i) => keep[i])
}

/** Douglas–Peucker simplification; a closed ring is split at its farthest vertex so both halves have ends. */
export function simplifyRing(points: Point[], tolerance: number): Point[] {
  if (points.length < 4) return points
  const [fx, fy] = points[0],
    [lx, ly] = points[points.length - 1]
  if (Math.hypot(fx - lx, fy - ly) > 1e-6) return simplifyOpen(points, tolerance)
  let far = 1,
    best = -1
  points.forEach(([x, y], i) => {
    const d = Math.hypot(x - fx, y - fy)
    if (d > best) {
      best = d
      far = i
    }
  })
  const a = simplifyOpen(points.slice(0, far + 1), tolerance),
    b = simplifyOpen(points.slice(far), tolerance)
  return [...a, ...b.slice(1, -1)]
}

export const ringArea = (ring: readonly Point[]) => {
  let a = 0
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i],
      [x1, y1] = ring[(i + 1) % ring.length]
    a += x0 * y1 - x1 * y0
  }
  return Math.abs(a / 2)
}

/** Specks smaller than this, in pixels², are dropped from traced outlines. */
export const MIN_RING_AREA_PX = 3

/**
 * Boundary rings of the pixels where `inside(code)` holds, in image pixels (pixel edges at integers).
 * Marching squares over a 0/2 grid at level 1, padded by one cell so every ring closes. Rings
 * under `minArea` px² are dropped.
 */
export function maskRings(
  raster: { width: number; height: number; codes: Uint8Array | Float32Array },
  inside: (code: number) => boolean,
  minArea = MIN_RING_AREA_PX,
  tolerance = 0.3,
): Point[][] {
  const w = raster.width + 2,
    h = raster.height + 2
  const values = new Float32Array(w * h)
  let any = false
  for (let y = 0; y < raster.height; y++)
    for (let x = 0; x < raster.width; x++)
      if (inside(raster.codes[y * raster.width + x])) {
        values[(y + 1) * w + x + 1] = 2
        any = true
      }
  if (!any) return []
  const lines = gridContours({ width: w, height: h, values }, 1, 1000).levels.find((l) => l.level === 1)?.lines ?? []
  return lines
    .map((line) =>
      simplifyRing(
        line.map(([c, r]) => [c - 1 + 0.5, r - 1 + 0.5] as Point),
        tolerance,
      ),
    )
    .filter((ring) => ring.length >= 3 && ringArea(ring) >= minArea)
}
