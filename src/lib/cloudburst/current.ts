/** Directions in the same north-up grid as GeoToolkit drainage. The nearest
 * mapped channel supplies a tangent across its width, including at bends.
 * River polygons still define the actual wetted outline in the renderer. */
export class ChannelField {
  readonly pixels: Uint8Array
  private readonly distance: Float32Array
  constructor(readonly size: number) {
    this.distance = new Float32Array(size * size).fill(Infinity)
    this.pixels = new Uint8Array(size * size * 4)
  }
  segment(u: number, v: number, endU: number, endV: number) {
    const last = this.size - 1
    const x = u * last,
      y = v * last
    const dx = (endU - u) * last,
      dy = (endV - v) * last
    const length = Math.hypot(dx, dy)
    if (length < 1e-5) return
    const reach = 8
    const loX = Math.max(0, Math.floor(x + Math.min(dx, 0) - reach))
    const hiX = Math.min(last, x + Math.max(dx, 0) + reach)
    const loY = Math.max(0, Math.floor(y + Math.min(dy, 0) - reach))
    const hiY = Math.min(last, y + Math.max(dy, 0) + reach)
    for (let row = loY; row <= hiY; row++) {
      for (let col = loX; col <= hiX; col++) {
        const i = row * this.size + col
        const t = Math.max(0, Math.min(1, ((col - x) * dx + (row - y) * dy) / (length * length)))
        const d = (col - x - t * dx) ** 2 + (row - y - t * dy) ** 2
        if (d >= this.distance[i] || d > reach * reach) continue
        this.distance[i] = d
        this.pixels[i * 4] = Math.round(127.5 + (127.5 * dx) / length)
        this.pixels[i * 4 + 1] = Math.round(127.5 + (127.5 * dy) / length)
        this.pixels[i * 4 + 2] = 255
        this.pixels[i * 4 + 3] = 255
      }
    }
  }
}
