/**
 * Laying a trip's lines along the tracks, roads and footpaths that carry them (`trace-lines.mjs`). Pure: a graph out of
 * OpenStreetMap ways, the cheapest way through it, and how far that ends up from the line there was.
 */

const RAD = Math.PI / 180
/** Metres between two points, flat, which is right to a few parts in a thousand over a city. */
export function metres([ax, ay], [bx, by]) {
  return 6371008.8 * RAD * Math.hypot((bx - ax) * Math.cos(((ay + by) / 2) * RAD), by - ay)
}
export const lengthOf = (line) => line.slice(1).reduce((sum, point, i) => sum + metres(line[i], point), 0)

/** From a point to a segment, and where on it. */
function toSegment(p, a, b) {
  const kx = Math.cos(p[1] * RAD)
  const [dx, dy] = [(b[0] - a[0]) * kx, b[1] - a[1]]
  const size = dx * dx + dy * dy
  const t = size ? Math.min(1, Math.max(0, ((p[0] - a[0]) * kx * dx + (p[1] - a[1]) * dy) / size)) : 0
  return metres(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
}
export function toLine(point, line) {
  if (line.length === 1) return metres(point, line[0])
  let best = Infinity
  for (let i = 1; i < line.length; i += 1) best = Math.min(best, toSegment(point, line[i - 1], line[i]))
  return best
}

/** Leaves out points that move the line by less than `tolerance` metres (Douglas-Peucker). */
export function simplify(line, tolerance) {
  const keep = new Set([0, line.length - 1])
  const stack = [[0, line.length - 1]]
  while (stack.length) {
    const [from, to] = stack.pop()
    let [far, at] = [tolerance, -1]
    for (let i = from + 1; i < to; i += 1) {
      const off = toSegment(line[i], line[from], line[to])
      if (off > far) [far, at] = [off, i]
    }
    if (at < 0) continue
    keep.add(at)
    stack.push([from, at], [at, to])
  }
  return line.filter((_, i) => keep.has(i))
}

/**
 * Takes out the places where a line goes back on itself for a moment and then on again. A train does not reverse to
 * change tracks, but a graph that knows no switches lets it.
 */
export function unfold(line, reach = 150) {
  const out = [...line]
  const turns = (i) => {
    const kx = Math.cos(out[i][1] * RAD)
    const [ax, ay] = [(out[i][0] - out[i - 1][0]) * kx, out[i][1] - out[i - 1][1]]
    const [bx, by] = [(out[i + 1][0] - out[i][0]) * kx, out[i + 1][1] - out[i][1]]
    return ax * bx + ay * by < -0.9 * Math.hypot(ax, ay) * Math.hypot(bx, by)
  }
  for (let i = 1; i + 2 < out.length; i += 1)
    if (turns(i) && turns(i + 1) && metres(out[i], out[i + 1]) < reach) {
      out.splice(i, 2)
      i = Math.max(0, i - 2)
    }
  return out
}

/** Points by square, for asking what is near without looking at all of them. */
class Squares {
  constructor(size = 0.002) {
    this.size = size
    this.map = new Map()
  }
  key(x, y) {
    return x * 1e6 + y
  }
  add(point, value) {
    const key = this.key(Math.floor(point[0] / this.size), Math.floor(point[1] / this.size))
    const list = this.map.get(key)
    if (list) list.push(value)
    else this.map.set(key, [value])
  }
  *near(point, reach) {
    const [rx, ry] = [reach / (111195 * Math.cos(point[1] * RAD)), reach / 111195]
    for (let x = Math.floor((point[0] - rx) / this.size); x <= Math.floor((point[0] + rx) / this.size); x += 1)
      for (let y = Math.floor((point[1] - ry) / this.size); y <= Math.floor((point[1] + ry) / this.size); y += 1)
        yield* this.map.get(this.key(x, y)) ?? []
  }
}

/** Nodes no farther apart than this, so a line can start and end beside its station and not at the next bend. */
const STEP = 25

/**
 * A graph of ways: `{ id, nodes, geometry: [{ lat, lon }], tags }` as Overpass writes them with `out body geom`.
 * `weigh(tags)` gives how much longer a metre of it counts, or nothing to leave the way out, and `oneway(tags)` 1, -1
 * or 0.
 */
export function graphOf(ways, weigh, oneway = () => 0) {
  const at = []
  const links = []
  const ids = new Map()
  const squares = new Squares()
  const add = (point) => {
    at.push(point)
    links.push([])
    squares.add(point, at.length - 1)
    return at.length - 1
  }
  const node = (id, point) => {
    if (!ids.has(id)) ids.set(id, add(point))
    return ids.get(id)
  }
  for (const { nodes, geometry, tags = {} } of ways) {
    const weight = weigh(tags)
    if (!weight || !geometry) continue
    const way = oneway(tags)
    const join = (a, b) => {
      const size = metres(at[a], at[b])
      if (way >= 0) links[a].push({ to: b, size, weight, tags })
      if (way <= 0) links[b].push({ to: a, size, weight, tags })
    }
    for (let i = 1; i < nodes.length; i += 1) {
      if (!geometry[i - 1] || !geometry[i]) continue
      const [a, b] = [geometry[i - 1], geometry[i]].map(({ lon, lat }) => [lon, lat])
      let before = node(nodes[i - 1], a)
      const parts = Math.ceil(metres(a, b) / STEP)
      for (let part = 1; part < parts; part += 1) {
        const next = add([a[0] + ((b[0] - a[0]) * part) / parts, a[1] + ((b[1] - a[1]) * part) / parts])
        join(before, next)
        before = next
      }
      join(before, node(nodes[i], b))
    }
  }
  return {
    at,
    links,
    near(point, reach) {
      const found = []
      for (const i of squares.near(point, reach)) {
        const off = metres(point, at[i])
        if (off <= reach) found.push({ node: i, off })
      }
      return found.sort((a, b) => a.off - b.off)
    },
  }
}

/** A heap of `[cost, node]`, the cheapest first. */
class Heap {
  list = []
  push(item) {
    const { list } = this
    let i = list.push(item) - 1
    while (i) {
      const up = (i - 1) >> 1
      if (list[up][0] <= item[0]) break
      list[i] = list[up]
      i = up
    }
    list[i] = item
  }
  pop() {
    const { list } = this
    const [top, last] = [list[0], list.pop()]
    if (!list.length) return top
    let i = 0
    for (;;) {
      let down = 2 * i + 1
      if (down >= list.length) break
      if (down + 1 < list.length && list[down + 1][0] < list[down][0]) down += 1
      if (list[down][0] >= last[0]) break
      list[i] = list[down]
      i = down
    }
    list[i] = last
    return top
  }
}

/**
 * The cheapest way from any of `from` to any of `to`, each `{ node, cost }`. `extra(link, node)` multiplies what a link
 * costs. Null when they do not meet.
 */
export function cheapest(graph, from, to, extra = () => 1) {
  const cost = new Map()
  const before = new Map()
  const heap = new Heap()
  const ends = new Map(to.map(({ node, cost: last }) => [node, last]))
  for (const { node, cost: first } of from)
    if (first < (cost.get(node) ?? Infinity)) {
      cost.set(node, first)
      heap.push([first, node])
    }
  let [best, last] = [Infinity, -1]
  while (heap.list.length) {
    const [so, node] = heap.pop()
    if (so >= best) break
    if (so > cost.get(node)) continue
    if (ends.has(node) && so + ends.get(node) < best) [best, last] = [so + ends.get(node), node]
    for (const link of graph.links[node]) {
      const next = so + link.size * link.weight * extra(link, link.to)
      if (next < (cost.get(link.to) ?? Infinity)) {
        cost.set(link.to, next)
        before.set(link.to, node)
        heap.push([next, link.to])
      }
    }
  }
  if (last < 0) return null
  const nodes = [last]
  while (before.has(nodes[0])) nodes.unshift(before.get(nodes[0]))
  return { cost: best, nodes, line: nodes.map((node) => graph.at[node]) }
}

/** One line is "JR成田線" on one stretch of track and "成田線" on the next. */
const plainName = (name = '') => name.normalize('NFKC').replace(/^JR\s*/, '')
/** The words of a line's name that tell it from others. */
const wordsOf = (name = '') =>
  (name.toLowerCase().match(/[a-zō]{4,}/g) ?? []).filter(
    (word) => !/^(line|main|loop|local|rapid|express|limited)$/.test(word),
  )

/**
 * Which lines a drawn line runs on: the track called what the ride is, or else the fewest names of track that pass its
 * points. Tracks lie side by side for miles, so the closest one at any point may be another company's.
 */
export function namesAlong(graph, line, called, reach = 45) {
  const by = new Map()
  const words = wordsOf(called)
  const same = new Set()
  line.forEach((point, i) => {
    for (const { node } of graph.near(point, reach))
      for (const { tags } of graph.links[node]) {
        if (!tags.name) continue
        const name = plainName(tags.name)
        by.set(name, (by.get(name) ?? new Set()).add(i))
        if (words.some((word) => wordsOf(tags['name:en']).includes(word))) same.add(name)
      }
  })
  const names = []
  const left = new Set(line.map((_, i) => i))
  const take = (name) => {
    names.push(name)
    for (const i of by.get(name)) left.delete(i)
    by.delete(name)
  }
  // A company's name is on all its lines, so one that only crosses this one is not it.
  for (const name of same) if (by.get(name).size >= line.length * 0.3) take(name)
  // What the track of its own name leaves out is often only a station that several lines share.
  if (left.size <= Math.max(2, line.length * 0.15) && names.length) return names
  while (by.size && left.size) {
    const gain = ([, points]) => [...points].filter((i) => left.has(i)).length
    const top = [...by].reduce((a, b) => (gain(b) > gain(a) ? b : a))
    if (!gain(top)) break
    take(top[0])
  }
  return names
}

/**
 * A ride along its tracks, kept to the line there was. Null when nothing carries it. A bus turns from street to street,
 * the last of them often without a name, so with `byName` off any road will do.
 */
export function traceRide(graph, line, { called, byName = true, reach = 300, stray = 150 } = {}) {
  const names = new Set(byName ? namesAlong(graph, line, called) : [])
  const own = ({ tags }) => names.has(plainName(tags.name))
  const ends = (point) => {
    const near = graph.near(point, reach)
    const mine = near.filter(({ node }) => graph.links[node].some(own))
    return (mine.length ? mine : near).map(({ node, off }) => ({ node, cost: off * 12 }))
  }
  const far = new Map()
  const extra = (link, node) => {
    if (!far.has(node)) far.set(node, toLine(graph.at[node], line))
    const off = Math.min(20, (far.get(node) / stray) ** 2)
    return (1 + off) * (names.size && !own(link) ? 3 : 1)
  }
  const found = cheapest(graph, ends(line[0]), ends(line[line.length - 1]), extra)
  return found && { ...found, names: [...names] }
}

/** A walk between two points along streets and paths, from door to door. */
export function traceWalk(graph, start, end, reach = 160) {
  const ends = (point) =>
    graph
      .near(point, reach)
      .slice(0, 60)
      .map(({ node, off }) => ({ node, cost: off * 2 }))
  const found = cheapest(graph, ends(start), ends(end))
  if (!found) return null
  return { ...found, line: [start, ...found.line, end] }
}

/** The farthest any point of one line is from another, in metres. */
export const apart = (points, line) => points.reduce((most, point) => Math.max(most, toLine(point, line)), 0)
