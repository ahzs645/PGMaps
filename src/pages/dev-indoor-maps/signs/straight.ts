import type { Spot } from './cutShape.ts'

/** Without the points that lie within `flat` of a line between their neighbours (Douglas and Peucker). The ends stay. */
export function straight(points: readonly Spot[], flat: number): Spot[] {
  const keep = new Set([0, points.length - 1])
  const todo: [number, number][] = [[0, points.length - 1]]
  for (let range = todo.pop(); range; range = todo.pop()) {
    const [from, to] = range
    const [[ax, ay], [bx, by]] = [points[from], points[to]]
    const long = Math.hypot(bx - ax, by - ay)
    let [far, at] = [flat, -1]
    for (let i = from + 1; i < to; i++) {
      const [x, y] = points[i]
      const off = long ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / long : Math.hypot(x - ax, y - ay)
      if (off > far) [far, at] = [off, i]
    }
    if (at < 0) continue
    keep.add(at)
    todo.push([from, at], [at, to])
  }
  return points.filter((_, i) => keep.has(i))
}
