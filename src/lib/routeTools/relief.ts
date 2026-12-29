import { strFromU8, unzipSync } from 'fflate'
import { lineBounds, segmentMetres, type LngLat } from './geometry'

const N = 64
export function mapMember(bytes: Uint8Array, ref: string) {
  const file = unzipSync(bytes, { filter: (f) => f.name === ref && f.originalSize < 64000 })[ref]
  if (!file) throw Error('No terrain grid for this route.')
  const text = strFromU8(file)
  if (!readRelief(text)) throw Error('This terrain grid is unavailable.')
  return text
}
type Extent = [west: number, north: number, width: number, height: number]
export function readRelief(text?: string, detail = false) {
  if (!text) return
  try {
    const [box, diff] = JSON.parse(text)
    if (
      !Array.isArray(box) ||
      box.length !== 4 ||
      !box.every(Number.isFinite) ||
      box[2] <= 0 ||
      box[3] <= 0 ||
      !Array.isArray(diff) ||
      diff.length !== (N + 1) ** 2
    )
      return
    let z = 0
    const grid = diff.map((d) => (z += d))
    if (!grid.every((v) => Number.isFinite(v) && v >= -500 && v <= 7000)) return
    const min = Math.min(...grid),
      max = Math.max(...grid)
    const step = detail
      ? max - min < 300
        ? 10
        : 20
      : ([10, 20, 50, 100, 200, 500, 1000].find((v) => (max - min) / v <= 16) ?? 1000)
    // Interpolate contours on two triangles per cell, including saddles.
    const bands = [
      '#82a999',
      '#9abda7',
      '#b1cdb1',
      '#ccd9af',
      '#e1e3bd',
      '#eee2bf',
      '#dbc4a1',
      '#cbb599',
      '#dfd0bd',
      '#f3f1e6',
    ]
    const paths: string[][] = bands.map(() => [])
    const lines: string[] = [],
      indexLines: string[] = []
    const labels: { x: number; y: number; z: number }[] = []
    function triangle(x: number, y: number, a: number, b: number, c: number, dir: number) {
      const low = Math.min(a, b, c),
        high = Math.max(a, b, c)
      for (let k = Math.floor(low / step) * step + step; k <= high; k += step) {
        const pts: string[] = []
        const add = (u: number, v: number) => pts.push((x + dir * u).toFixed(2) + ' ' + (y + dir * v).toFixed(2))
        if (a < k !== b < k) add((k - a) / (b - a), 0)
        if (a < k !== c < k) add(0, (k - a) / (c - a))
        if (b < k !== c < k) {
          const f = (k - b) / (c - b)
          add(1 - f, f)
        }
        if (pts.length === 2) {
          const major = detail && k % (step * 5) === 0
          ;(major ? indexLines : lines).push('M' + pts.join('L'))
          if (
            major &&
            x > 4 &&
            x < N - 4 &&
            y > 3 &&
            y < N - 3 &&
            labels.length < 16 &&
            !labels.some((p) => Math.hypot(p.x - x, p.y - y) < 10)
          ) {
            const [u, v] = pts[0].split(' ').map(Number)
            labels.push({ x: u, y: v, z: k })
          }
        }
      }
    }
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = y * (N + 1) + x,
          a = grid[i],
          b = grid[i + 1],
          c = grid[i + N + 1],
          d = grid[i + N + 2]
        const k = Math.floor((9 * ((a + b + c + d) / 4 - min)) / Math.max(1, max - min))
        // Northwest illumination over the height ramp.
        const shade = detail ? Math.max(-2, Math.min(2, Math.round((d - a) / 9))) : 0
        paths[Math.max(0, Math.min(9, k + shade))].push('M' + x + ' ' + y + 'h1.02v1.02h-1.02Z')
        triangle(x, y, a, b, c, 1)
        triangle(x + 1, y + 1, d, c, b, -1)
      }
    return {
      extent: box as Extent,
      step,
      min,
      max,
      lines: lines.join(''),
      indexLines: indexLines.join(''),
      labels,
      detail,
      centre: grid[(grid.length - 1) / 2],
      bands: bands.map((fill, i) => ({ fill, d: paths[i].join('') })).filter((p) => p.d),
    }
  } catch {
    return
  }
}

export function routeMap(points: LngLat[], extent?: Extent, zoom = 1, at?: LngLat) {
  const [w, s, e, n] = lineBounds(points) ?? [0, 0, 0, 0]
  const cos = Math.max(0.01, Math.cos(((s + n) * Math.PI) / 360))
  const size = Math.max(0.001, (e - w) * cos, n - s) * 1.24
  const [left, top, width, height] = extent ?? [(e + w - size / cos) / 2, (s + n + size) / 2, size / cos, size]
  const project = ([x, y]: LngLat): LngLat => [((x - left) * N) / width, ((top - y) * N) / height]
  const side = N / zoom
  const [cx, cy] = at ? project(at) : [N / 2, N / 2]
  const clamp = (p: number) => Math.max(0, Math.min(N - side, p - side / 2))
  const x = clamp(cx),
    y = clamp(cy)
  function unproject(u: number, v: number): LngLat {
    return [left + ((x + u * side) * width) / N, top - ((y + v * side) * height) / N]
  }
  function path(line: LngLat[]) {
    return line
      .map(
        (p, i) =>
          (i ? 'L' : 'M') +
          project(p)
            .map((d) => d.toFixed(3))
            .join(' '),
      )
      .join('')
  }
  function nearest(u: number, v: number) {
    let best = side * 0.07,
      index = -1
    points.forEach((p, i) => {
      const [a, b] = project(p),
        d = Math.hypot(a - x - u * side, b - y - v * side)
      if (d < best) {
        best = d
        index = i
      }
    })
    return index
  }
  return {
    project,
    unproject,
    path,
    nearest,
    viewBox: [x, y, side, side].join(' '),
    zoom,
    metres: Math.round(segmentMetres(unproject(0, 0.5), unproject(1, 0.5))),
  }
}
