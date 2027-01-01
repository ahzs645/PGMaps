/**
 * A binary max-heap ordered by a list of numbers, first differing number first. Keys that tie are
 * returned in no set order, so a caller that needs one ends its key with a tie-break. No DOM access.
 */
export class MaxHeap<T> {
  private items: { key: number[]; value: T }[] = []
  private static less(a: number[], b: number[]) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]
    return false
  }
  get size() {
    return this.items.length
  }
  push(key: number[], value: T) {
    const h = this.items
    h.push({ key, value })
    let i = h.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (!MaxHeap.less(h[p].key, h[i].key)) break
      ;[h[p], h[i]] = [h[i], h[p]]
      i = p
    }
  }
  peekKey() {
    return this.items[0]?.key
  }
  pop() {
    const h = this.items
    const top = h[0]
    const last = h.pop()!
    if (h.length) {
      h[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1
        let m = i
        if (l < h.length && MaxHeap.less(h[m].key, h[l].key)) m = l
        if (r < h.length && MaxHeap.less(h[m].key, h[r].key)) m = r
        if (m === i) break
        ;[h[m], h[i]] = [h[i], h[m]]
        i = m
      }
    }
    return top
  }
}
