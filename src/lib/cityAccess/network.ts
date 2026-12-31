/** Shortest times on a directed graph. No DOM, no city: the builder and the tests hand it arcs. */

/** Arcs grouped by the node they leave: `to`/`cost` from `start[node]` up to `start[node + 1]`. */
export type Arcs = { nodes: number; start: Int32Array; to: Int32Array; cost: Float64Array }
export type Arc = [from: number, to: number, cost: number]
/** Arcs laid over a graph after it was built, by the node they leave. */
export type Overlay = Map<number, [to: number, cost: number][]>

export function groupArcs(nodes: number, arcs: Arc[]): Arcs {
  const start = new Int32Array(nodes + 1)
  for (const [from] of arcs) start[from + 1]++
  for (let i = 0; i < nodes; i++) start[i + 1] += start[i]
  const next = start.slice(0, nodes)
  const to = new Int32Array(arcs.length)
  const cost = new Float64Array(arcs.length)
  for (const [from, head, value] of arcs) {
    const slot = next[from]++
    to[slot] = head
    cost[slot] = value
  }
  return { nodes, start, to, cost }
}

class Queue {
  private keys: number[] = []
  private nodes: number[] = []
  get size() {
    return this.keys.length
  }
  push(key: number, node: number) {
    let i = this.keys.length
    this.keys.push(key)
    this.nodes.push(node)
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (this.keys[parent] <= key) break
      this.keys[i] = this.keys[parent]
      this.nodes[i] = this.nodes[parent]
      i = parent
    }
    this.keys[i] = key
    this.nodes[i] = node
  }
  pop(): [key: number, node: number] {
    const top: [number, number] = [this.keys[0], this.nodes[0]]
    const key = this.keys.pop()!
    const node = this.nodes.pop()!
    const size = this.keys.length
    if (size) {
      let i = 0
      for (let child = 1; child < size; child = 2 * i + 1) {
        if (child + 1 < size && this.keys[child + 1] < this.keys[child]) child++
        if (this.keys[child] >= key) break
        this.keys[i] = this.keys[child]
        this.nodes[i] = this.nodes[child]
        i = child
      }
      this.keys[i] = key
      this.nodes[i] = node
    }
    return top
  }
}

function settle(
  arcs: Arcs,
  overlay: Overlay | null,
  times: Float64Array,
  queue: Queue,
  limit: number,
  changed?: Map<number, number>,
) {
  const reach = (node: number, time: number) => {
    if (time >= times[node] || time > limit) return
    if (changed && !changed.has(node)) changed.set(node, times[node])
    times[node] = time
    queue.push(time, node)
  }
  while (queue.size) {
    const [time, node] = queue.pop()
    if (time > times[node]) continue
    for (let i = arcs.start[node]; i < arcs.start[node + 1]; i++) reach(arcs.to[i], time + arcs.cost[i])
    for (const [to, cost] of overlay?.get(node) ?? []) reach(to, time + cost)
  }
}

/** The time from the nearest seed to every node, `Infinity` past `limit`. */
export function timesFrom(arcs: Arcs, seeds: [node: number, time: number][], limit = Infinity): Float64Array {
  const times = new Float64Array(arcs.nodes).fill(Infinity)
  const queue = new Queue()
  for (const [node, time] of seeds) {
    if (time >= times[node] || time > limit) continue
    times[node] = time
    queue.push(time, node)
  }
  settle(arcs, null, times, queue, limit)
  return times
}

export function addArcs(overlay: Overlay, added: Arc[]) {
  for (const [from, to, cost] of added) {
    const list = overlay.get(from)
    if (list) list.push([to, cost])
    else overlay.set(from, [[to, cost]])
  }
}

/** Removes arcs that were the last ones added. */
export function removeArcs(overlay: Overlay, added: Arc[]) {
  for (const [from] of added) {
    const list = overlay.get(from)!
    list.pop()
    if (!list.length) overlay.delete(from)
  }
}

/**
 * Updates `times` in place for arcs just added to the overlay, visiting only the nodes that get
 * quicker. Returns those nodes with the time each had, so a trial can be undone.
 */
export function improveTimes(
  arcs: Arcs,
  overlay: Overlay,
  times: Float64Array,
  added: Arc[],
  limit = Infinity,
): Map<number, number> {
  const changed = new Map<number, number>()
  const queue = new Queue()
  for (const node of new Set(added.map(([from]) => from)))
    if (Number.isFinite(times[node])) queue.push(times[node], node)
  settle(arcs, overlay, times, queue, limit, changed)
  return changed
}
