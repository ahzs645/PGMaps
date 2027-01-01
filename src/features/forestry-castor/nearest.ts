/**
 * Exact nearest-point distance in the plane: a static 2-d tree over typed arrays, standing in for
 * RANN::nn2 (k = 1, Euclidean) in the disturbance indicators. Built once per source set.
 */
export class NearestSet {
  private readonly xs: Float64Array
  private readonly ys: Float64Array
  /** Point order of the tree: the median of each range is its node, split by depth parity. */
  private readonly order: Int32Array

  constructor(xs: readonly number[], ys: readonly number[]) {
    if (!xs.length || xs.length !== ys.length) throw new Error('A nearest-point set needs matching coordinates.')
    this.xs = Float64Array.from(xs)
    this.ys = Float64Array.from(ys)
    this.order = Int32Array.from(xs, (_, i) => i)
    this.build(0, xs.length, 0)
  }

  private build(lo: number, hi: number, depth: number) {
    // Median splits keep the recursion depth at log2(n).
    if (hi - lo <= 1) return
    const mid = (lo + hi) >> 1
    const key = depth % 2 === 0 ? this.xs : this.ys
    this.select(lo, hi - 1, mid, key)
    this.build(lo, mid, depth + 1)
    this.build(mid + 1, hi, depth + 1)
  }

  /** Quickselect: puts the k-th smallest of order[lo..hi] by `key` at k. */
  private select(lo: number, hi: number, k: number, key: Float64Array) {
    const order = this.order
    while (hi > lo) {
      const pivot = key[order[(lo + hi) >> 1]]
      let i = lo
      let j = hi
      while (i <= j) {
        while (key[order[i]] < pivot) i++
        while (key[order[j]] > pivot) j--
        if (i <= j) {
          const swap = order[i]
          order[i] = order[j]
          order[j] = swap
          i++
          j--
        }
      }
      if (k <= j) hi = j
      else if (k >= i) lo = i
      else return
    }
  }

  /** Euclidean distance from (x, y) to the nearest point of the set. */
  distance(x: number, y: number): number {
    let best = Infinity
    const visit = (lo: number, hi: number, depth: number) => {
      if (hi <= lo) return
      const mid = (lo + hi) >> 1
      const p = this.order[mid]
      const dx = x - this.xs[p]
      const dy = y - this.ys[p]
      const d = dx * dx + dy * dy
      if (d < best) best = d
      if (hi - lo === 1) return
      const diff = depth % 2 === 0 ? dx : dy
      if (diff < 0) {
        visit(lo, mid, depth + 1)
        if (diff * diff < best) visit(mid + 1, hi, depth + 1)
      } else {
        visit(mid + 1, hi, depth + 1)
        if (diff * diff < best) visit(lo, mid, depth + 1)
      }
    }
    visit(0, this.order.length, 0)
    return Math.sqrt(best)
  }
}
