import type { Surface, XY } from './grid'

export interface Peak {
  id: number
  pixel: number
  h: number
  area: number
  clipped?: boolean
  outline: XY[][]
}
/** Normalised Gaussian, ignoring nodata, then an eight-connected marker watershed.
 * Equal-height fronts expand in arrival order. Only the highest raw metre cell represents a basin. */
export function delineate({ width: w, height: h, canopy: z }: Surface, sigma: number) {
  const size = w * h
  const smooth = new Float64Array(size),
    normal = new Float64Array(size)
  const blurred = new Float64Array(size)
  const radius = Math.round(4 * sigma)
  const weights = Array.from({ length: radius + 1 }, (_, i) => Math.exp(-0.5 * (i / sigma) ** 2))
  for (let i = 0; i < size; i++) {
    for (let k = Math.max(-radius, -(i % w)); k <= Math.min(radius, w - 1 - (i % w)); k++) {
      if (!Number.isFinite(z[i + k])) continue
      const f = weights[Math.abs(k)]
      blurred[i] += f * z[i + k]
      normal[i] += f
    }
  }
  for (let i = 0; i < size; i++) {
    let n = 0
    for (let k = -radius; k <= radius; k++) {
      const j = i + k * w
      if (j < 0 || j >= size) continue
      const f = weights[Math.abs(k)]
      smooth[i] += f * blurred[j]
      n += f * normal[j]
    }
    smooth[i] /= Math.max(n, 1e-6)
  }
  const labels = new Int32Array(size)
  const neighbours = (i: number, fn: (j: number) => void) => {
    for (let y = -w; y <= w; y += w)
      for (let x = -1; x <= 1; x++) {
        const j = i + y + x
        if (j >= 0 && j < size && j !== i && (i % w) + x >= 0 && (i % w) + x < w) fn(j)
      }
  }
  for (let i = 0; i < size; i++)
    if (z[i] > 3 && smooth[i] >= 4) {
      labels[i] = -1
      neighbours(i, (j) => {
        if (smooth[j] > smooth[i]) labels[i] = 0
      })
    }
  const peaks = new Map<number, Peak>()
  const heap: number[] = [],
    time = new Int32Array(size)
  let step = 0
  function first(i: number, j: number) {
    return smooth[i] > smooth[j] || (smooth[i] === smooth[j] && time[i] < time[j])
  }
  function enqueue(i: number, id: number) {
    labels[i] = id
    time[i] = ++step
    let n = heap.length
    while (n && first(i, heap[(n - 1) >> 1])) {
      heap[n] = heap[(n - 1) >> 1]
      n = (n - 1) >> 1
    }
    heap[n] = i
  }
  for (let i = 0; i < size; i++)
    if (labels[i] === -1) {
      const id = peaks.size + 1
      peaks.set(id, { id, pixel: i, h: z[i], area: 0, outline: [] })
      const stack = [i]
      enqueue(i, id)
      while (stack.length)
        neighbours(stack.pop()!, (j) => {
          if (labels[j] === -1) {
            enqueue(j, id)
            stack.push(j)
          }
        })
    }
  while (heap.length) {
    const i = heap[0],
      last = heap.pop()!
    if (heap.length) {
      let n = 0
      while (n * 2 + 1 < heap.length) {
        let c = n * 2 + 1
        if (c + 1 < heap.length && first(heap[c + 1], heap[c])) c++
        if (first(last, heap[c])) break
        heap[n] = heap[c]
        n = c
      }
      heap[n] = last
    }
    const p = peaks.get(labels[i])!
    if (z[i] > p.h || (z[i] === p.h && i < p.pixel)) {
      p.pixel = i
      p.h = z[i]
    }
    p.area++
    // The property is an apex mask. Only missing raster context or the edge
    // of the source window clips a basin, not the requested parcel boundary.
    if (i < w || i >= size - w || i % w === 0 || i % w === w - 1) p.clipped = true
    neighbours(i, (j) => {
      if (!Number.isFinite(z[j])) p.clipped = true
      if (labels[j] === 0 && z[j] > 3) enqueue(j, p.id)
    })
  }
  const tops = new Map<number, Peak>()
  for (const p of peaks.values()) if (p.h > 10) tops.set(p.pixel, p)
  return { tops, labels }
}

/** Trace exposed 1 m edges. A crown can have more than one loop, including interior holes. */
export function crownEdges(s: Surface, labels: Int32Array, selected: Map<number, Peak>) {
  const w = s.width
  for (let i = 0; i < labels.length; i++) {
    const p = selected.get(labels[i])
    if (!p) continue
    const x = s.x + (i % w),
      y = s.y - Math.floor(i / w)
    if (labels[i - w] !== p.id)
      p.outline.push([
        [x, y],
        [x + 1, y],
      ])
    if (i % w === w - 1 || labels[i + 1] !== p.id)
      p.outline.push([
        [x + 1, y],
        [x + 1, y - 1],
      ])
    if (labels[i + w] !== p.id)
      p.outline.push([
        [x + 1, y - 1],
        [x, y - 1],
      ])
    if (i % w === 0 || labels[i - 1] !== p.id)
      p.outline.push([
        [x, y - 1],
        [x, y],
      ])
  }
  for (const p of selected.values()) {
    const paths: XY[][] = []
    const edges = p.outline
    while (edges.length) {
      const path = edges.pop()!
      paths.push(path)
      for (;;) {
        const [x, y] = path[path.length - 1]
        if (path[0][0] === x && path[0][1] === y) break
        const j = edges.findIndex((e) => e[0][0] === x && e[0][1] === y)
        if (j < 0) break
        path.push(edges.splice(j, 1)[0][1])
      }
    }
    p.outline = paths
  }
}
