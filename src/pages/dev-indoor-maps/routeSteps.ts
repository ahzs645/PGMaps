/**
 * The steps of a walk in OpenIndoorMaps' own words, for a walk the packaged visitor did not work out itself
 * (`ruledRoute.ts`). The visitor writes its steps inside its own module and hands out only the result, so its
 * rules are written again here and held to it word for word by `routeSteps.test.ts`. No DOM.
 *
 * After OpenIndoorMaps (`indoor-core/navigation.ts`, `campus-map/directions.ts`), Apache-2.0.
 */
import { storeyName } from './mapFloors'
import { levelFloors, type WorkerPath } from './tripShape'
import type { Trip } from './campus'

type Point = number[]
type Climb = { name: string; kind: string; rise: number; steps?: number; from: number; to: number }
export interface RoutePath extends WorkerPath {
  metres: number
  warnings: string[]
  nodes: { id: string; levelId: number; building: string; roomKey?: string; pointFeet: Point }[]
  edges: {
    id: string
    kind: string
    from: string
    connectorId?: string | null
    accessible?: string
    pointsFeet: [number, number, number][]
  }[]
  changes: Climb[]
}
type Step = { type: 'depart' | 'turn' | 'straight' | 'building' | 'climb' | 'arrive'; left?: boolean; message: string }
type Written = Step & { levelId: number; metres: number; points: Point[] }

const FOOT = 0.3048
const rules = { heading: 2, first: 0.5, bend: 5, together: 4, turn: 30, slight: 60, around: 150 }
const climbs = ['stairs', 'local-steps', 'ramp', 'elevator', 'escalator']
const between = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]) * FOOT
const angle = ([ax, ay]: Point, [bx, by]: Point) => (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI

type Leg = { way: Point; metres: number; barrier: boolean }
/** Turns by leg, and the way a person ends up facing. */
function turnsOf(legs: readonly Leg[], heading: Point | undefined) {
  const bends: { leg: number; heading: number; degrees: number }[] = []
  let start = 0
  legs.forEach(({ way, metres }, i) => {
    if (metres <= 1e-6) return
    if (!heading) {
      if (metres < rules.first) return
    } else {
      if (metres < rules.heading) return
      const degrees = angle(heading, way)
      if (Math.abs(degrees) >= rules.bend) bends.push({ leg: start, heading: i, degrees })
    }
    heading = way
    start = i + 1
  })
  const turns: typeof bends = []
  for (const bend of bends) {
    const last = turns.at(-1)
    if (
      last &&
      legs.slice(last.heading, bend.leg).reduce((sum, leg) => sum + leg.metres, 0) < rules.together &&
      (Math.abs(last.degrees) < rules.slight || Math.abs(bend.degrees) < rules.slight) &&
      !legs.slice(last.leg + 1, bend.leg + 1).some((leg) => leg.barrier)
    ) {
      last.degrees += bend.degrees
      if (last.degrees > 180) last.degrees -= 360
      if (last.degrees < -180) last.degrees += 360
      last.heading = bend.heading
    } else turns.push({ ...bend })
  }
  return {
    heading,
    turns: new Map(turns.filter((t) => Math.abs(t.degrees) >= rules.turn).map((t) => [t.leg, t.degrees])),
  }
}
const turnWords = (degrees: number) =>
  Math.abs(degrees) > rules.around
    ? 'Turn around'
    : (Math.abs(degrees) < rules.slight ? 'Bear ' : 'Turn ') + (degrees > 0 ? 'left' : 'right')

/** A long turn hidden in the first step or the last one is a step of its own. */
function splitEnds(steps: Written[]) {
  const side = (a: Point, b: Point, c: Point) => {
    const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]]
    const cross = ux * vy - uy * vx
    return Math.abs(cross) < Math.sqrt(3) * Math.abs(ux * vx + uy * vy) || cross === 0 ? undefined : cross > 0
  }
  const depart = steps[0]
  const first =
    depart?.type === 'depart' && depart.metres < rules.heading && steps[1]?.type === 'turn' ? steps[1] : depart
  const last = steps.at(-2)
  function split(step: Written | undefined, early: boolean) {
    if (!step || step.type === 'climb') return
    const points = early ? [...step.points].reverse() : step.points
    let at = points.length - 1
    while (at > 0 && between(points[at - 1], points[at]) < rules.heading) at--
    if (at < 1 || at + 2 >= points.length) return
    const [before, corner, after, end] = [points[at - 1], points[at], points[at + 1], points.at(-1)!]
    const left = side(before, corner, after)
    if (
      left === undefined ||
      between(corner, end) < rules.heading ||
      between(corner, after) < rules.heading / 2 ||
      left !== side(before, corner, end)
    )
      return
    const cut = early ? points.length - 1 - at : at
    const rest = step.points.slice(cut)
    const metres = rest.slice(1).reduce((sum, p, i) => sum + between(rest[i], p), 0)
    step.points = step.points.slice(0, cut + 1)
    step.metres -= metres
    const turned = left !== early
    steps.splice(steps.indexOf(step) + 1, 0, {
      type: 'turn',
      left: turned,
      message: 'Turn ' + (turned ? 'left' : 'right'),
      levelId: step.levelId,
      points: rest,
      metres,
    })
    if (early && step !== depart && step.type === 'turn') {
      const real = side(depart.points.at(-2)!, end, points.at(-2)!)
      if (real !== undefined && real !== step.left) {
        step.left = real
        step.message = 'Turn ' + (real ? 'left' : 'right')
      }
    }
  }
  if (steps.at(-1)?.type === 'arrive') split(last, false)
  if (depart?.type === 'depart') split(first, true)
}

function climbWords(change: Climb, all: readonly Climb[]) {
  const { kind, name, rise, steps, from, to } = change
  // Only where the trip has another of its kind to be told from.
  const own = all.some((c) => c !== change && c.kind === kind) ? name.split(' · ')[1] : undefined
  const what =
    kind === 'ramp'
      ? 'the ' + (own?.endsWith(' ramp') ? own : 'ramp')
      : kind === 'elevator'
        ? 'the lift'
        : `${steps} ${kind === 'local-steps' && own?.endsWith(' steps') ? own : 'steps'}`
  const metres = Math.abs(rise).toFixed(1).replace(/\.0$/, '')
  const floor = storeyName(levelFloors[to])
  return `Take ${what} ${rise > 0 ? 'up' : 'down'} ${metres} m ${levelFloors[from] === levelFloors[to] ? 'on' : 'to'} ${floor}.`
}

export function writeSteps(path: RoutePath, from: string, to: string): Trip['steps'] {
  const { nodes, edges, changes } = path
  if (!edges.length)
    return [{ floor: levelFloors[nodes[0].levelId], message: `You are at the hallway stop for ${to}`, metres: 0 }]
  const steps: Written[] = []
  let heading: Point | undefined
  let building: string | undefined
  let pending: (Leg & { a: Point; b: Point; levelId: number; change?: string })[] = []
  /** The points left out where straight pieces were joined, by the piece's last one. */
  const passed = new Map<Point, Point[]>()
  function flush() {
    if (!pending.length) return
    const read = turnsOf(pending, heading)
    heading = read.heading
    pending.forEach(({ a, b, metres, levelId, change }, i) => {
      const last = steps.at(-1)
      const degrees = read.turns.get(i)
      const add = (step: Step) => steps.push({ ...step, levelId, metres, points: [a, b] })
      if (!last) add({ type: 'depart', message: 'Start on the hallway pathway near ' + from })
      else if (degrees !== undefined) add({ type: 'turn', left: degrees > 0, message: turnWords(degrees) })
      else if (change !== undefined) add({ type: 'building', message: 'Continue into building ' + change })
      else if (last.type === 'climb' || last.levelId !== levelId) add({ type: 'straight', message: 'Head straight' })
      else {
        last.metres += metres
        last.points.push(b)
      }
    })
    pending = []
  }

  // Doors cut a straight hallway into many short edges, which are walked as one.
  type Piece = { edge: number; points: Point[] }
  const pieces: Piece[] = []
  let joined: Piece | undefined
  edges.forEach((edge, i) => {
    const node = nodes[i]
    const [a, b] = edge.pointsFeet
    if (
      node.id !== edge.from ||
      !['walk', 'door', 'opening'].includes(edge.kind) ||
      edge.connectorId ||
      edge.accessible === 'no' ||
      edge.pointsFeet.length !== 2 ||
      node.levelId !== nodes[i + 1].levelId ||
      a[2] !== b[2]
    ) {
      pieces.push({ edge: i, points: edge.pointsFeet })
      joined = undefined
      return
    }
    const before = joined && nodes[joined.edge]
    if (
      joined &&
      before &&
      !node.roomKey &&
      nodes[i - 1].building === node.building &&
      before.levelId === node.levelId
    ) {
      const [p, q] = joined.points
      const [ux, uy, vx, vy] = [q[0] - p[0], q[1] - p[1], b[0] - a[0], b[1] - a[1]]
      const ahead = ux * vx + uy * vy
      if (a.every((n, k) => n === q[k]) && ahead > 0 && Math.abs(ux * vy - uy * vx) <= 1e-7 * ahead) {
        const end = [...b]
        passed.set(end, [...(passed.get(q) ?? [q]), b])
        passed.delete(q)
        joined.points[1] = end
        return
      }
    }
    joined = { edge: i, points: [a, b] }
    pieces.push(joined)
  })

  let climbed = 0
  for (const { edge: i, points } of pieces) {
    const { kind } = edges[i]
    const [node, next] = [nodes[i], nodes[i + 1]]
    if (climbs.includes(kind)) {
      flush()
      const change = changes[climbed++]
      steps.push({
        type: 'climb',
        message: change ? climbWords(change, changes) : 'Take the steps',
        levelId: change?.from ?? next.levelId,
        metres: 0,
        points,
      })
      heading = undefined
      building = next.building
      continue
    }
    let entered = building !== undefined && building !== node.building
    building = node.building
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]]
      const metres = between(a, b)
      if (metres < 1e-6) continue
      pending.push({
        a,
        b,
        way: [b[0] - a[0], b[1] - a[1]],
        metres,
        barrier: entered,
        levelId: node.levelId,
        change: entered ? node.building : undefined,
      })
      entered = false
    }
  }
  flush()
  const end = nodes.at(-1)!
  steps.push({
    type: 'arrive',
    message: 'Arrive on the hallway pathway near ' + to,
    levelId: end.levelId,
    metres: 0,
    points: [edges.at(-1)!.pointsFeet.at(-1)!],
  })
  splitEnds(steps)
  return steps.map(({ message, levelId, points }) => {
    const all = points.flatMap((p, i) => (i ? (passed.get(p) ?? [p]) : [p]))
    return {
      message,
      floor: levelFloors[levelId],
      metres: all.slice(1).reduce((sum, p, i) => sum + between(all[i], p), 0),
    }
  })
}
