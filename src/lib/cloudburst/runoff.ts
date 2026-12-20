import { extractDrainage } from '@pgmaps/geo-toolkit/hydrology-analysis'

/** Ground and depth in metres. GeoToolkit supplies the downhill neighbour
 * (including diagonals). Always check the real free surface before routing
 * to it. The filled DEM used for drainage must never erase a pond. */
export class Runoff {
  readonly water: Float32Array
  readonly downstream: Int32Array
  readonly east: Float32Array
  readonly south: Float32Array
  private readonly change: Float32Array
  readonly size: number
  private peak = 0
  volume = 0
  constructor(
    readonly ground: Float32Array,
    readonly cellWidth: number,
  ) {
    this.size = Math.sqrt(ground.length)
    this.water = new Float32Array(ground.length)
    this.change = new Float32Array(ground.length)
    this.east = new Float32Array(ground.length)
    this.south = new Float32Array(ground.length)
    this.downstream = extractDrainage(
      { width: this.size, height: this.size, cellM: cellWidth, elevationM: ground },
      cellWidth ** 2,
    ).next
  }
  get remaining() {
    return this.peak ? this.volume / this.peak : 0
  }
  drain() {
    this.water.fill(0)
    this.east.fill(0)
    this.south.fill(0)
    this.volume = this.peak = 0
  }
  rain(u: number, v: number, radius: number, depth: number) {
    const n = this.size,
      x = u * (n - 1),
      y = v * (n - 1),
      r = radius * n
    for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(n - 1, y + r); j++) {
      for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(n - 1, x + r); i++) {
        const f = Math.max(0, 1 - ((i - x) ** 2 + (j - y) ** 2) / (r * r))
        this.water[j * n + i] += f * f * depth
      }
    }
  }
  // Split one frame's volume along the stroke. A fast drag should leave
  // one continuous swath, even on a device that skips pointer samples.
  pour(fromU: number, fromV: number, u: number, v: number, radius: number, depth: number) {
    const steps = Math.max(1, Math.ceil(Math.hypot(u - fromU, v - fromV) / (radius * 0.4)))
    for (let i = 1; i <= steps; i++)
      this.rain(fromU + ((u - fromU) * i) / steps, fromV + ((v - fromV) * i) / steps, radius, depth / steps)
  }
  soak(depth: number) {
    for (let i = 0; i < this.water.length; i++) this.water[i] += depth
  }
  step() {
    const { size: n, water: w, ground: g, change: d } = this
    d.fill(0)
    this.east.fill(0)
    this.south.fill(0)
    let total = 0
    for (let i = 0; i < w.length; i++) {
      const depth = w[i]
      if (!depth) continue
      if (i < n || i >= w.length - n || i % n === 0 || i % n === n - 1) {
        d[i] -= depth
        continue
      }
      const surface = g[i] + depth
      const left = Math.max(0, surface - g[i - 1] - w[i - 1])
      const right = Math.max(0, surface - g[i + 1] - w[i + 1])
      const up = Math.max(0, surface - g[i - n] - w[i - n])
      const down = Math.max(0, surface - g[i + n] - w[i + n])
      // Prefer the drainage network on slopes. Keep symmetric spreading
      // on level water, including when it overtops a depression.
      const j = this.downstream[i]
      const route = j >= 0 ? Math.max(0, Math.min(g[i] - g[j], surface - g[j] - w[j])) : 0
      const sum = left + right + up + down + route
      if (sum === 0) continue
      const rate = Math.min(0.22, (depth * 0.78) / sum)
      const routed = rate * route
      if (routed) d[j] += routed
      const dy = Math.round((j - i) / n)
      const dx = j - i - dy * n
      this.east[i] = ((right - left) * rate + dx * routed) / depth
      this.south[i] = ((down - up) * rate + dy * routed) / depth
      d[i] -= rate * sum
      d[i - 1] += left * rate
      d[i + 1] += right * rate
      d[i - n] += up * rate
      d[i + n] += down * rate
    }
    for (let i = 0; i < w.length; i++) {
      // Slow loss allows isolated puddles to recede and the renderer to sleep.
      const depth = (w[i] + d[i]) * 0.9985
      w[i] = depth > 0.00001 ? depth : 0
      total += w[i]
    }
    this.volume = total * this.cellWidth ** 2
    this.peak = Math.max(this.peak, this.volume)
    if (!total) this.peak = 0
  }
}
