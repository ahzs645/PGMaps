/** A line of some width, as flat strips. No DOM. */
export type Corner = [right: number, up: number]
/** How far the outside of a sharp bend may reach, in half widths. */
const SHARP = 2
/**
 * A line of points as flat strips, one to a run, that meet in a clean corner. `caps` is how far the line goes on past its
 * two ends. One that ends where it began is closed.
 */
export function ribbon(line: readonly Corner[], wide: number, caps: readonly [number, number] = [0, 0]): Corner[][] {
  const points = line.filter(([x, y], i) => !i || Math.hypot(x - line[i - 1][0], y - line[i - 1][1]) > 1e-9)
  const last = points.length - 1
  if (last < 1) return []
  const half = wide / 2
  const way = points.slice(1).map(([x, y], i): Corner => {
    const [dx, dy] = [x - points[i][0], y - points[i][1]]
    const long = Math.hypot(dx, dy)
    return [dx / long, dy / long]
  })
  const closed = last > 2 && Math.hypot(points[0][0] - points[last][0], points[0][1] - points[last][1]) < 1e-9
  /** The left and the right corner of the line at a point, between the runs that come and go there. */
  const edge = (at: Corner, from: Corner | undefined, to: Corner | undefined, cap: number): [Corner, Corner] => {
    const [a, b] = from && to ? [from[0] + to[0], from[1] + to[1]] : (from ?? to)!
    const long = Math.hypot(a, b)
    // A line that turns right back has no corner to share.
    const [dx, dy] = long < 1e-6 ? from! : [a / long, b / long]
    const [nx, ny] = [-dy, dx]
    const along = to ?? from!
    const reach = from && to ? Math.min(SHARP, 1 / Math.max(0.01, -along[1] * nx + along[0] * ny)) * half : half
    const on = from && to ? 0 : to ? -cap : cap
    const [x, y] = [at[0] + dx * on, at[1] + dy * on]
    return [
      [x + nx * reach, y + ny * reach],
      [x - nx * reach, y - ny * reach],
    ]
  }
  const edges = points.map((point, i) =>
    edge(
      point,
      way[i - 1] ?? (closed ? way[last - 1] : undefined),
      way[i] ?? (closed ? way[0] : undefined),
      i ? caps[1] : caps[0],
    ),
  )
  return way.map((_, i) => [edges[i][1], edges[i + 1][1], edges[i + 1][0], edges[i][0]])
}
