import type { Corridor, Point, RouteInput } from './transitiveBundling'

// Local ground metres, close enough for fitting blocks within Prince George.
const east = 65400
const north = 111320
const vector = (a: Point, b: Point) => ({ x: (b[0] - a[0]) * east, y: (b[1] - a[1]) * north })
const distance = (a: Point, b: Point) => Math.hypot((b[0] - a[0]) * east, (b[1] - a[1]) * north)
type Section = { a: Point; b: Point; services: string[] }
type Step = { from: Point; to: Point }

// A trip can leave a straight road for a stop one block away, then return
// to the same road (e.g. 5 and 55 at Alward). Fold these before bundling,
// only for the compact city diagram. Require a straight approach
// and exit in the same direction so real turns and terminal loops survive.
export function foldShortDetours({ id, coordinates: path }: RouteInput): RouteInput {
  const coordinates: Point[] = []
  for (let i = 0; i < path.length; i++) {
    const a = path[i]
    coordinates.push(a)
    let start = i
    while (start > 0 && distance(path[start], a) < 140) start--
    if (start === 0) continue
    const u = vector(path[start], a)
    const length = Math.hypot(u.x, u.y)
    const across = (p: Point) => {
      const v = vector(a, p)
      return Math.abs(v.x * u.y - v.y * u.x) / length
    }
    if (path.slice(start, i).some((p) => across(p) > 16)) continue
    let deviation = 0,
      travelled = 0
    for (let j = i + 1; j < path.length - 1; j++) {
      const b = path[j]
      travelled += distance(path[j - 1], b)
      deviation = Math.max(deviation, across(b))
      if (travelled > 800 || deviation > 135) break
      if (deviation < 48 || across(b) > 18 || distance(a, b) > 235) continue
      const v = vector(a, b)
      if ((v.x * u.x + v.y * u.y) / length < -32) continue
      let end = j
      while (end < path.length - 1 && distance(b, path[end]) < 130) end++
      if (end === path.length - 1 || path.slice(j, end + 1).some((p) => across(p) > 23)) continue
      const w = vector(b, path[end])
      if (w.x * u.x + w.y * u.y < 0.985 * length * Math.hypot(w.x, w.y)) continue
      i = j - 1
      break
    }
  }
  return { id, coordinates }
}

type Bundle = {
  ids: string[]
  ends: Arm[]
  offset: Map<string, number>
  before: Map<string, Set<string>>
  visited: Set<string>
  reference?: Map<string, number>
}
type Directed = { bundle: Bundle; orientation: number }
type Arm = Directed & { angle: number; exits: Arm[] }
const cosine = (a: Arm, b: Arm) => Math.cos(a.angle - b.angle)

// Follow a pair of routes along their entire common path. In particular,
// a sharper bend or a third line joining should not make them swap sides.
function tracePair(a: string, b: string, seed: Bundle) {
  const key = a < b ? a + '/' + b : b + '/' + a
  const group: Directed[] = []
  function add(bundle: Bundle, orientation: number) {
    if (bundle.visited.has(key)) return
    bundle.visited.add(key)
    group.push({ bundle, orientation })
  }
  add(seed, 1)
  let score = 0
  for (const { bundle, orientation } of group) {
    for (const arm of bundle.ends) {
      const sign = arm.orientation * orientation
      const left = arm.exits.filter((e) => e.bundle.ids.includes(a))
      const right = arm.exits.filter((e) => e.bundle.ids.includes(b))
      const common = left.filter((e) => right.includes(e))
      // At a three-way split keep a wider stack intact even when it
      // bends (e.g. 89/91/96 in the Hart). Otherwise follow the two
      // straightest approaches. The spur can choose its own order.
      if (common.length) {
        const larger = [arm, ...common].filter((a) => a.bundle.ids.length > 2)
        const paired =
          common.length === 2 &&
          larger.length === 2 &&
          larger[0].bundle.ids.every((id) => larger[1].bundle.ids.includes(id)) &&
          larger[0].bundle.ids.length === larger[1].bundle.ids.length
        const next = paired ? larger.find((a) => a !== arm)! : common.sort((x, y) => cosine(arm, x) - cosine(arm, y))[0]
        // At a crossroads where one route also has a spur, its two
        // collinear legs can go to different sides of the spur (e.g. 16
        // on Tyner). Otherwise it would cross its neighbour at a fork.
        // In the compact diagram the wider pair of roads can also turn
        // across a narrower through branch. Let the turning lanes reorder
        // here so 161 can join 5/55 on Victoria without splitting 15/46.
        const width = Math.min(arm.bundle.ids.length, next.bundle.ids.length)
        const throughBranch =
          arm.bundle.reference &&
          next.bundle.reference &&
          [...left, ...right].some(
            (e) => e.bundle.ids.length < width && (cosine(e, arm) < -0.94 || cosine(e, next) < -0.94),
          )
        const split =
          arm.exits.length > 2 && left.length !== right.length && (cosine(arm, next) < -0.996 || throughBranch)
        if (paired ? larger.includes(arm) : !split && !common.some((e) => cosine(e, next) < cosine(arm, next))) {
          add(next.bundle, -sign * next.orientation)
        }
      }
      for (const x of left) {
        for (const y of right) {
          if (x === y) continue
          // Read the exits clockwise around the node. Prefer a clear fork
          // over an ambiguous branch and give tighter turns more weight.
          const weight = left.length === 1 && right.length === 1 ? 1 : 0.1
          const turn = 1 + 0.25 * Math.max(cosine(arm, x), cosine(arm, y))
          const side = Math.sign(arm.exits.indexOf(x) - arm.exits.indexOf(y))
          // A crossing at a shallow fork hides both colours for longer.
          const fork = 1 + 0.5 * Math.max(0, cosine(x, y)) ** 2
          score += (sign * side * weight * turn * fork) / (x.bundle.ids.length + y.bundle.ids.length)
        }
      }
    }
  }
  // A compact exchange swallows real forks. Break ties with the lane
  // order on the same stretch of road in the more detailed graph.
  if (!score) {
    for (const { bundle, orientation } of group) {
      const ref = bundle.reference
      if (!ref?.has(a) || !ref.has(b)) continue
      score = Math.sign(ref.get(b)! - ref.get(a)!) * orientation * 0.001
      break
    }
  }
  return { a, b, group, score }
}

function orderLanes(nodes: Map<Point, Arm[]>, bundles: Bundle[]) {
  for (const arms of nodes.values()) {
    arms.sort((a, b) => a.angle - b.angle)
    arms.forEach((arm, i) => {
      arm.exits = [...arms.slice(i + 1), ...arms.slice(0, i)]
    })
  }
  const pairs: ReturnType<typeof tracePair>[] = []
  for (const bundle of bundles) {
    for (const [i, a] of bundle.ids.entries()) {
      for (const b of bundle.ids.slice(i + 1)) {
        const pair = tracePair(a, b, bundle)
        if (pair.group.length) pairs.push(pair)
      }
    }
  }
  // Resolve competing requests at opposite ends of a shared road once
  // for the entire common path. Preserve earlier decisions transitively.
  for (const { a, b, group, score } of pairs.sort((a, b) => Math.abs(b.score) - Math.abs(a.score))) {
    let dir = Math.sign(score) || 1
    for (const { bundle, orientation } of group) {
      if (bundle.before.get(b)!.has(a)) dir = orientation
      if (bundle.before.get(a)!.has(b)) dir = -orientation
    }
    for (const { bundle, orientation } of group) {
      const [first, last] = orientation === dir ? [a, b] : [b, a]
      const before = bundle.before.get(first)!
      if (before.has(last)) continue
      for (const [id, set] of bundle.before) {
        if (id === last || set.has(last)) {
          set.add(first)
          before.forEach((prev) => set.add(prev))
        }
      }
    }
  }
  for (const { ids, offset, before } of bundles) {
    ids.forEach((id) => offset.set(id, before.get(id)!.size - (ids.length - 1) / 2))
  }
}

// Position each contiguous block as a whole, allowing a short service to
// peel away while through routes keep their exact positions. For every
// possible shift in half-lane increments, retain the least disruptive
// path to that point. Break ties in favour of centred, narrow bundles.
function positionRun(run: Directed[]) {
  type Shift = { cost: number; shift: number; prev?: Shift }
  let choices: Shift[] = []
  for (const [i, { bundle, orientation }] of run.entries()) {
    const prev = run[i - 1]
    const common = prev?.bundle.ids.filter((id) => bundle.ids.includes(id)) ?? []
    const delta = common.map(
      (id) => prev.bundle.offset.get(id)! * prev.orientation - bundle.offset.get(id)! * orientation,
    )
    const width = bundle.ids.length
    // Allow a narrow bundle to shift an extra half lane as a pair
    // leaves, keeping the through lanes straight. Keep solo routes
    // centred and the outermost lane within three slots of the road.
    const maxShift = Math.max(0, Math.min(width > 1 ? width : 0, 7 - width))
    choices = Array.from({ length: 2 * maxShift + 1 }, (_, k) => {
      const shift = (k - maxShift) / 2
      const centering = 0.04 * (shift / width) ** 2
      let best: Shift = { cost: choices.length ? Infinity : centering, shift }
      for (const prior of choices) {
        // Put any necessary taper at the less crowded intersection.
        const movement = delta.reduce((s, d) => s + Math.abs(d + prior.shift - shift), 0)
        const cost = centering + prior.cost + movement * (width + prev.bundle.ids.length)
        if (cost < best.cost) best = { cost, shift, prev: prior }
      }
      return best
    })
  }
  let best = choices.sort((a, b) => a.cost - b.cost)[0]
  for (const { bundle, orientation } of run.reverse()) {
    bundle.offset.forEach((slot, id) => bundle.offset.set(id, slot + orientation * best.shift))
    best = best.prev!
  }
}

function shiftLanes(nodes: Map<Point, Arm[]>, bundles: Bundle[]) {
  const through = new Map<Arm, Arm>()
  for (const arms of nodes.values()) {
    const options = arms.flatMap((a, i) => arms.slice(i + 1).map((b) => ({ a, b, cos: cosine(a, b) })))
    for (const { a, b, cos } of options.sort((x, y) => x.cos - y.cos)) {
      // Within twenty degrees of straight ahead.
      if (cos > -0.94) break
      if (through.has(a) || through.has(b) || !a.bundle.ids.some((id) => b.bundle.ids.includes(id))) continue
      through.set(a, b)
      through.set(b, a)
    }
  }
  const visited = new Set<Bundle>()
  const degree = (b: Bundle) => b.ends.filter((e) => through.has(e)).length
  // Start at a road end, then pick up any remaining loops.
  for (const bundle of [...bundles].sort((a, b) => degree(a) - degree(b))) {
    if (visited.has(bundle)) continue
    const first = bundle.ends.find((e) => through.has(e))
    if (!first) continue
    const run: Directed[] = [first]
    visited.add(bundle)
    let next = through.get(first)
    while (next && !visited.has(next.bundle)) {
      visited.add(next.bundle)
      run.push({ bundle: next.bundle, orientation: -next.orientation })
      const end = next.bundle.ends.find((e) => e !== next)
      next = end && through.get(end)
    }
    positionRun(run)
  }
}

// Fit long, nearly collinear runs as a whole, including their junctions.
// Only simplify if every point stays within the deviation budget. Real bends
// split the fit into two runs. A branch uses the very same adjusted junction.
function align(steps: Step[], positions: Map<Point, Point>) {
  const a = steps[0].from,
    b = steps[steps.length - 1].to
  const { x, y } = vector(a, b)
  const length = Math.hypot(x, y)
  let error = 55,
    split = 0
  for (let i = 1; i < steps.length; i++) {
    const v = vector(a, steps[i].from)
    const distance = length ? Math.abs(v.x * y - v.y * x) / length : Math.hypot(v.x, v.y)
    if (distance > error) {
      error = distance
      split = i
    }
  }
  if (split) {
    align(steps.slice(0, split), positions)
    align(steps.slice(split), positions)
    return
  }
  if (length < 1) return
  // The opposite sides of divided streets often alternate in the source
  // data. Use one axis for a near-cardinal run, including each branch point.
  const axis = Math.abs(x) < Math.abs(y) ? 0 : 1
  if (length > 220 && Math.min(Math.abs(x), Math.abs(y)) < Math.min(90, length * 0.035)) {
    const nodes = [a, ...steps.map((s) => s.to)]
    const mean = nodes.reduce((sum, p) => sum + p[axis], 0) / nodes.length
    for (const node of nodes) {
      const position: Point = [...(positions.get(node) ?? node)]
      position[axis] = mean
      positions.set(node, position)
    }
    return
  }
  for (const { from } of steps.slice(1)) {
    const v = vector(a, from)
    const t = (v.x * x + v.y * y) / (length * length)
    if (t > 0 && t < 1) positions.set(from, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
  }
}

export function alignStreets(corridors: Corridor[], hidden: Set<string>, detail?: Corridor[]) {
  const nodes = new Map<Point, Section[]>()
  const runs = corridors.map((c) => {
    return c.diagram.slice(1).map((b, i) => {
      const a = c.diagram[i]
      const edge: Section = { a, b, services: c.routes }
      for (const p of [a, b]) {
        if (!nodes.has(p)) nodes.set(p, [])
        nodes.get(p)!.push(edge)
      }
      return edge
    })
  })
  const opposite = (e: Section, p: Point) => (e.a === p ? e.b : e.a)
  const continuation = new Map<Point, Map<Section, Section>>()
  for (const [p, edges] of nodes) {
    const pairs = new Map<Section, Section>()
    const options: { a: Section; b: Section; score: number }[] = []
    for (const [i, a] of edges.entries()) {
      const u = vector(p, opposite(a, p))
      for (const b of edges.slice(i + 1)) {
        const v = vector(p, opposite(b, p))
        const cosine = -(u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1)
        // A short spur should not make every through service swap sides
        // around the bend. Match a full bundle even on a sharper turn.
        const sharedTurn =
          a.services.length > 1 &&
          a.services.length === b.services.length &&
          a.services.every((id, k) => b.services[k] === id)
        if (edges.length === 2 || cosine > 0.75 || (sharedTurn && cosine > 0)) options.push({ a, b, score: cosine })
      }
    }
    for (const { a, b } of options.sort((a, b) => b.score - a.score)) {
      if (pairs.has(a) || pairs.has(b)) continue
      pairs.set(a, b)
      pairs.set(b, a)
    }
    continuation.set(p, pairs)
  }
  const used = new Set<Section>()
  const positions = new Map<Point, Point>()
  for (const edges of runs) {
    for (const seed of edges) {
      if (used.has(seed)) continue
      const steps: Step[] = [{ from: seed.a, to: seed.b }]
      used.add(seed)
      for (const first of [seed.a, seed.b]) {
        let from = first
        let edge = continuation.get(from)?.get(seed)
        while (edge && !used.has(edge)) {
          used.add(edge)
          const to = opposite(edge, from)
          if (first === seed.b) steps.push({ from, to })
          else steps.unshift({ from: to, to: from })
          from = to
          edge = continuation.get(from)?.get(edge)
        }
      }
      align(steps, positions)
    }
  }

  // A station absorbs all approaches below its marker. Each outside
  // section can therefore choose an order that fits the next real fork.
  // Match directed road segments before screen projection. The two
  // graphs can traverse the same road in opposite directions.
  const references = new Map<string, Map<string, number>>()
  for (const { points, lanes } of detail ?? []) {
    const order = lanes?.[0]
    if (!order || order.size < 2) continue
    const reverse = new Map([...order].map(([id, n]) => [id, -n]))
    for (let i = 1; i < points.length; i++) {
      references.set(points[i - 1] + ' ' + points[i], order)
      references.set(points[i] + ' ' + points[i - 1], reverse)
    }
  }
  const arms = new Map<Point, Arm[]>()
  const bundles = corridors.map(({ routes, points, diagram, startExchange, endExchange }) => {
    const ids = routes.filter((id) => !hidden.has(id))
    const bundle: Bundle = {
      ends: [],
      ids,
      offset: new Map(),
      before: new Map(ids.map((id) => [id, new Set()])),
      visited: new Set(),
    }
    if (detail && ids.length > 1) {
      for (let i = 1; i < points.length && !bundle.reference; i++) {
        bundle.reference = references.get(points[i - 1] + ' ' + points[i])
      }
    }
    const arm = (p: Point, q: Point, orientation: number) => {
      const { x, y } = vector(positions.get(p) ?? p, positions.get(q) ?? q)
      if (!arms.has(p)) arms.set(p, [])
      const next: Arm = { bundle, angle: Math.atan2(-y, x), orientation, exits: [] }
      arms.get(p)!.push(next)
      bundle.ends.push(next)
    }
    if (!startExchange) arm(diagram[0], diagram[1], 1)
    if (!endExchange) arm(diagram.at(-1)!, diagram.at(-2)!, -1)
    return bundle
  })
  orderLanes(arms, bundles)
  shiftLanes(arms, bundles)
  return corridors.map((c, i) => ({
    ...c,
    diagram: c.diagram.map((p) => positions.get(p) ?? p),
    lanes: runs[i].map(() => bundles[i].offset),
  }))
}
