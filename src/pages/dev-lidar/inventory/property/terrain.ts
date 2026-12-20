import type { Surface, XY } from './grid'

/** Single flow direction to the steepest lower neighbour. Flats and pits stop flow. */
export function terrain(s: Surface) {
  const { ground: z, width: w } = s
  if (!z) return null
  const flow = new Uint32Array(z.length),
    next = new Int32Array(z.length).fill(-1),
    inflow = new Uint8Array(z.length)
  const slope = new Float32Array(z.length).fill(NaN),
    shade = new Uint8Array(z.length)
  for (let i = 0; i < z.length; i++) {
    if (!Number.isFinite(z[i])) continue
    flow[i] = 1
    let grade = 0
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        if ((i % w) + x < 0 || (i % w) + x >= w || (!x && !y)) continue
        const j = i + y * w + x,
          d = (z[i] - z[j]) / (x && y ? Math.SQRT2 : 1)
        if (d > grade) {
          grade = d
          next[i] = j
        }
      }
    if (next[i] >= 0) inflow[next[i]]++
    if (i % w && i % w < w - 1) {
      const dx = (z[i + 1] - z[i - 1]) / 2,
        dy = (z[i + w] - z[i - w]) / 2
      slope[i] = 100 * Math.hypot(dx, dy)
      shade[i] = Math.min(255, Math.max(40, (185 * (1 + 0.7 * (dx + dy))) / Math.hypot(1, dx, dy)))
    }
  }
  const queue: number[] = []
  let peakFlow = 0
  for (let i = 0; i < z.length; i++) if (flow[i] && !inflow[i]) queue.push(i)
  while (queue.length) {
    const i = queue.pop()!,
      j = next[i]
    // All incoming paths have already contributed when a cell leaves the queue.
    peakFlow = Math.max(peakFlow, flow[i])
    if (j < 0) continue
    flow[j] += flow[i]
    if (!--inflow[j]) queue.push(j)
  }
  return { flow, slope, shade, next, peakFlow }
}
export type Terrain = ReturnType<typeof terrain>
export function watershed(t: NonNullable<Terrain>, outlet: number) {
  const hit = new Uint8Array(t.flow.length)
  hit[outlet] = 1
  const seen = new Uint8Array(hit.length)
  for (let i = 0; i < hit.length; i++) {
    if (seen[i]) continue
    let j = i
    const path: number[] = []
    while (j !== -1 && !hit[j] && !seen[j]) {
      path.push(j)
      seen[j] = 1
      j = t.next[j]
    }
    if (j !== -1 && hit[j]) for (const k of path) hit[k] = 1
  }
  return hit
}
export function pixel(s: Surface, [x, y]: XY) {
  const col = Math.floor(x - s.x),
    row = Math.floor(s.y - y)
  return col >= 0 && row >= 0 && col < s.width && row < s.height ? row * s.width + col : -1
}
export function profile(s: Surface, t: Terrain, path: XY[], width: number) {
  let start = 0
  const rows = [] as {
    station: number
    elevation: number | null
    grade: number | null
    length: number | null
    canopy: number | null
    flow: number | null
  }[]
  let previous: number | null = null
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i - 1],
      dx = path[i][0] - x,
      dy = path[i][1] - y,
      d = Math.hypot(dx, dy)
    if (!d) continue
    for (let a = start ? 20 - (start % 20) : 0; a < d + 20; a += 20) {
      const m = Math.min(a, d),
        index = pixel(s, [x + (dx * m) / d, y + (dy * m) / d])
      const z = s.ground?.[index],
        elevation = z != null && Number.isFinite(z) ? z : null
      const run = start + m - (rows.at(-1)?.station ?? 0),
        rise = previous !== null && elevation !== null ? elevation - previous : null
      rows.push({
        station: start + m,
        elevation,
        grade: rise !== null && run ? (100 * rise) / run : null,
        length: rise !== null ? Math.hypot(run, rise) : null,
        canopy: Number.isFinite(s.canopy[index]) ? s.canopy[index] : null,
        flow: t?.flow[index] || null,
      })
      previous = elevation
      if (m === d) break
    }
    start += d
  }
  return { rows, distance: start, nominalHa: (width * start) / 10000 }
}
