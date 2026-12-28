import type { LonLat } from '../../src/lib/cityAccess/types'

const METRES_PER_DEGREE = 111_320

export function metresBetween(a: LonLat, b: LonLat) {
  const east = (a[0] - b[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180)
  return Math.hypot(east, a[1] - b[1]) * METRES_PER_DEGREE
}

/** Distance in metres from a point to a line, on a plane at the point's latitude. */
export function metresToLine(point: LonLat, line: number[][]) {
  const kx = METRES_PER_DEGREE * Math.cos((point[1] * Math.PI) / 180)
  let nearest = Infinity
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - point[0]) * kx
    const ay = (line[i - 1][1] - point[1]) * METRES_PER_DEGREE
    const dx = (line[i][0] - point[0]) * kx - ax
    const dy = (line[i][1] - point[1]) * METRES_PER_DEGREE - ay
    const length2 = dx * dx + dy * dy
    const t = length2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length2)) : 0
    nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy))
  }
  return nearest
}

/** Points every `step` metres along a line, its two ends included. */
export function along(line: LonLat[], step: number): LonLat[] {
  const points: LonLat[] = [line[0]]
  let left = step
  for (let i = 1; i < line.length; i++) {
    const length = metresBetween(line[i - 1], line[i])
    for (let at = left; at < length; at += step) {
      const t = at / length
      points.push([
        line[i - 1][0] + t * (line[i][0] - line[i - 1][0]),
        line[i - 1][1] + t * (line[i][1] - line[i - 1][1]),
      ])
      left = at + step
    }
    left -= length
  }
  points.push(line.at(-1)!)
  return points
}

export const lineMetres = (line: LonLat[]) =>
  line.slice(1).reduce((sum, point, i) => sum + metresBetween(line[i], point), 0)

/** Finds the points near a place without looking at all of them. */
export class PointIndex {
  private bins = new Map<string, number[]>()
  private readonly points: LonLat[]
  constructor(points: LonLat[], keep: (index: number) => boolean = () => true) {
    this.points = points
    points.forEach((point, i) => {
      if (!keep(i)) return
      const key = this.bin(point).join()
      const list = this.bins.get(key)
      if (list) list.push(i)
      else this.bins.set(key, [i])
    })
  }
  private bin([lon, lat]: LonLat) {
    return [Math.floor(lon * 400), Math.floor(lat * 700)]
  }
  /** Indices within `metres`, nearest first. */
  within(point: LonLat, metres: number): { index: number; metres: number }[] {
    const reach = metres / METRES_PER_DEGREE
    const reachEast = reach / Math.cos((point[1] * Math.PI) / 180)
    const [x0, y0] = this.bin([point[0] - reachEast, point[1] - reach])
    const [x1, y1] = this.bin([point[0] + reachEast, point[1] + reach])
    const found = []
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (const index of this.bins.get(`${x},${y}`) ?? []) {
          const distance = metresBetween(point, this.points[index])
          if (distance <= metres) found.push({ index, metres: distance })
        }
    return found.sort((a, b) => a.metres - b.metres || a.index - b.index)
  }
}
