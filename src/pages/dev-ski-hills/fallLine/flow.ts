import { fallAt, onGround, type Part, type Point, type Sample, type Surface } from './analysis'

export interface TracePoint extends Point {
  y: number
  /** Horizontal distance from the release, in metres along the trace. */
  distance: number
}
export interface Trace {
  points: TracePoint[]
  /** First side the trace left the estimated run on, even if it subsequently came back. */
  exit: 'left' | 'right' | null
}

const RANGE = 100

/** Nearest point on this way, interpolating the left and right widths between observations. */
function locate(p: Point, samples: Sample[], first: number, last: number) {
  let best = Infinity,
    exit: Trace['exit'] = null,
    foot = false
  for (let j = first; j < last; j++) {
    const a = samples[j],
      b = samples[j + 1]
    const dx = b.x - a.x,
      dz = b.z - a.z
    const length2 = dx * dx + dz * dz
    if (length2 < 1e-12) continue
    const along = ((p.x - a.x) * dx + (p.z - a.z) * dz) / length2
    const t = Math.max(0, Math.min(1, along))
    // Outside a bend the two adjacent segments can have the same closest endpoint.
    // Use its position and right vector on both, so rounding cannot choose a different exit.
    const corner = t === 0 ? a : t === 1 ? b : null
    const px = p.x - (corner ? corner.x : a.x + t * dx)
    const pz = p.z - (corner ? corner.z : a.z + t * dz)
    const distance2 = px * px + pz * pz
    if (distance2 >= best) continue
    best = distance2
    foot = j + 1 === samples.length - 1 && along >= 1 - 1e-9
    const across = corner ? px * corner.rx + pz * corner.rz : pz * dx - px * dz
    const side = across < 0 ? 'left' : 'right'
    const width = corner ? corner[side] : a[side] + t * (b[side] - a[side])
    exit = distance2 > width * width ? side : null
  }
  return { exit, foot }
}

/** A path of steepest descent, without speed, inertia or steering. Never step uphill or off the grid. */
function trace(surface: Surface, part: Part, index: number, across: number): Trace {
  const { samples } = part
  const s = samples[index]
  const x = s.x + across * s.rx,
    z = s.z + across * s.rz
  const points: TracePoint[] = [{ x, z, y: surface.elevation(x, z), distance: 0 }]
  let exit: Trace['exit'] = null
  // Stay on the release branch, even when a different way crosses it or the trail doubles back.
  const reach = Math.ceil(((RANGE + Math.max(s.left, s.right)) * (samples.length - 1)) / part.length) + 1
  const first = Math.max(0, index - reach),
    last = Math.min(samples.length - 1, index + reach)
  while (points.length <= 100) {
    const prev = points[points.length - 1]
    const fall = fallAt(surface, prev.x, prev.z)
    const slope = Math.hypot(fall.x, fall.z)
    if (slope < 0.005) break
    let step = Math.min(2, RANGE - prev.distance)
    let next: TracePoint | undefined
    while (step >= 0.25) {
      const x = prev.x + (step * fall.x) / slope,
        z = prev.z + (step * fall.z) / slope
      if (onGround(surface.ground, x, z)) {
        const y = surface.elevation(x, z)
        if (y < prev.y - 0.0001) {
          next = { x, z, y, distance: prev.distance + step }
          break
        }
      }
      step /= 2
    }
    if (!next) break
    const here = locate(next, samples, first, last)
    if (here.foot) {
      // End at the last cross section. A full step past the end can give a false exit.
      const end = samples[samples.length - 1]
      const remaining = (p: Point) => (end.x - p.x) * end.rz - (end.z - p.z) * end.rx
      const before = remaining(prev)
      if (before <= 0) break
      const t = before / (before - Math.min(0, remaining(next)))
      const x = prev.x + t * (next.x - prev.x)
      const z = prev.z + t * (next.z - prev.z)
      const y = surface.elevation(x, z)
      if (y >= prev.y) break
      next = { x, z, y, distance: prev.distance + t * step }
      exit ??= locate(next, samples, first, last).exit
    } else exit ??= here.exit
    points.push(next)
    if (here.foot) break
  }
  return { points, exit }
}

/** Five releases per row, about 30 m apart down the run. Cap the row count on long trails. */
export function dropBalls(surface: Surface, part: Part) {
  const count = Math.min(40, Math.max(1, Math.round(part.length / 30)))
  const traces: Trace[] = []
  for (let row = 0; row < count; row++) {
    const index = Math.floor((row / count) * (part.samples.length - 1))
    const s = part.samples[index]
    for (const f of [-0.8, -0.4, 0, 0.4, 0.8]) {
      traces.push(trace(surface, part, index, f * (f < 0 ? s.left : s.right)))
    }
  }
  return { traces, stayed: traces.filter((ball) => !ball.exit).length }
}
