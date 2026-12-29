/**
 * Indoor directions under our own rules (`campusRules.ts`): the added links joined to the packaged network,
 * closed areas and locked doors shut, and places to avoid made longer. The visitor's worker is asked as before,
 * on a copy of its text (`routeGraph.ts`). Where its answer is the walk the visitor gives, the visitor's own
 * trip is passed on untouched, so rules that a trip does not meet change nothing about it. No DOM.
 */
import { insideMetres, isInside } from './areaShape'
import {
  areasAt,
  doorState,
  outagesAt,
  type CampusRules,
  type ClosedArea,
  type DoorRule,
  type OutOfService,
  type Problem,
} from './campusRules'
import type { Place, Profile, Trip, Visitor } from './campus'
import { hallParts } from './hallSpots'
import { liftCars } from './liftCars'
import { floorOf, lineOf, patchWorker, planOf, type GraphEdge, type RouteGraph } from './routeGraph'
import { writeSteps, type RoutePath } from './routeSteps'

/** The packaged route worker: where it is, its text, and a way to ask a changed copy one question. */
export interface RouteWorker {
  url: string
  text: string
  graph: RouteGraph
  run(text: string, input: object, signal: AbortSignal): Promise<unknown>
}
/** A trip and what our rules have to say about it. */
export interface RuledTrip extends Trip {
  /** The walk by the network's own ids. */
  walked?: RoutePath
  /** Doors on the way that have a rule. */
  doors?: DoorRule[]
  /** And those in front of its two ends, which it does not go through. */
  beside?: DoorRule[]
  /** Areas to avoid that it goes through all the same. */
  through?: ClosedArea[]
  /** Lifts and stairs out of service that it uses. Only when a trip is asked for as if they were not. */
  broken?: OutOfService[]
}
/** Shut doors are shut, or a last resort: used only where there is no other way. */
export type ShutDoors = 'shut' | 'last'

/** Longer than any walk on campus, so that one shut door is worse than any way round. */
export const LAST_RESORT = 100_000
const UNCHECKED = 'Door hours and closed areas could not be checked for this trip.'
/** A metre inside an area to avoid counts as this many. */
export const AVOID = 5
/** The drawing's ends of a link and the network's points must agree this well. */
const NEAR = 0.05
const ADDED = 1_000_000

/**
 * An edge nobody can walk now. The visitor's worker leaves out edges by their tags. One of our own is used, not a
 * door's: with a door's own tag it would also refuse every room beside that door.
 */
const CLOSED = 'closed'
const linkTag = (id: string) => 'link:' + id
/** A link or a door of the network, as its edges are tagged. Entrances and rooms are not on it. */
export function doorTag({ at }: DoorRule): string | undefined {
  return 'link' in at ? linkTag(at.link) : 'door' in at ? String(at.door) : undefined
}
/** From a landing of the network into the lift's car. */
function rideAt(graph: RouteGraph, vertex: number) {
  const floor = floorOf(graph, vertex)
  const [x, y] = graph.v[vertex]
  const at = planOf([x, -y])
  const row = liftCars.find(
    (l) => l.at && l.floors.includes(floor) && Math.hypot(l.at[0] - at[0], l.at[1] - at[1]) < 0.1,
  )
  return row?.door ? { floor, line: [at, row.door, row.car.at] } : undefined
}
const tagsOf = ({ door, gateEnd, flags = [] }: GraphEdge) =>
  [door, gateEnd, ...flags].filter((tag) => tag !== undefined).map(String)

/** Whether a lift, stairs or a ramp of the network is the one that is out of service. */
export const isOut = ({ at }: Pick<OutOfService, 'at'>, climb?: { k?: string; id?: string; name?: string }) =>
  !!climb && ('lift' in at ? climb.k === 'elevator' && climb.name === at.lift : climb.id === at.stairs)

/**
 * The rules as they stand at one moment, on the packaged network. `trace` has every trip say what it goes by, and
 * `ends` are where the trip is between: a spot in a hallway (`hallSpots.ts`) is on the network only for those.
 */
export function ruledGraph(
  packaged: RouteGraph,
  rules: CampusRules,
  at: Date,
  trace = false,
  ends: readonly string[] = [],
) {
  const problems: Problem[] = []
  const links = rules.links.flatMap((link, item): GraphEdge[] => {
    const ends = [link.from, link.to].map((end) => {
      let [best, least] = [-1, NEAR]
      packaged.v.forEach((v, i) => {
        const [x, z] = planOf([v[0], -v[1]])
        const away = Math.hypot(x - end[0], z - end[1])
        if (away <= least && floorOf(packaged, i) === link.floor) [best, least] = [i, away]
      })
      return best
    })
    if (ends.includes(-1) || ends[0] === ends[1]) {
      problems.push({ item, id: link.id, message: 'Its ends are not on points of the walking network on that floor.' })
      return []
    }
    const [[ax, ay], [bx, by]] = ends.map((i) => packaged.v[i])
    return [
      {
        a: ends[0],
        b: ends[1],
        m: Math.hypot(ax - bx, ay - by) * 0.3048,
        k: 'door',
        sourceIndex: ADDED + item,
        door: linkTag(link.id),
      },
    ]
  })
  const spots = hallParts(packaged, ends)
  const graph: RouteGraph = {
    ...packaged,
    v: [...packaged.v, ...spots.vertices],
    places: [...packaged.places, ...spots.stops],
  }
  const add = [...links, ...spots.edges]
  const edges = [...graph.e, ...add]
  const metres = new Map(edges.map((edge) => ['central-edge:' + edge.sourceIndex, edge.m]))
  const byId = new Map(edges.map((edge) => ['central-edge:' + edge.sourceIndex, edge]))

  const areas = areasAt(rules, at).filter((area) => area.floor !== 'outdoors')
  const flags: [number, string][] = []
  const slow = new Map<number, number>()
  const within = new Map<string, ClosedArea[]>()
  if (areas.length)
    edges.forEach((edge, i) => {
      const on = new Set([floorOf(graph, edge.a), floorOf(graph, edge.b)])
      // The network goes up in front of a lift's door, and a person inside it.
      const cars = edge.k === 'elevator' ? [edge.a, edge.b].flatMap((v) => rideAt(graph, v) ?? []) : []
      const line = lineOf(graph, edge)
      for (const area of areas) {
        if (!on.has(area.floor as 'B')) continue
        const inside =
          insideMetres(line, area.ring) +
          cars.reduce((sum, car) => sum + (car.floor === area.floor ? insideMetres(car.line, area.ring) : 0), 0)
        if (!inside) continue
        const id = 'central-edge:' + edge.sourceIndex
        within.set(id, [...(within.get(id) ?? []), area])
        if (area.mode === 'closed') flags.push([i, CLOSED])
        else slow.set(i, (slow.get(i) ?? 0) + inside * (AVOID - 1))
      }
    })

  const outages = outagesAt(rules, at)
  /** The lifts and stairs that are out, by the ids of their edges. */
  const broken = new Map<string, OutOfService>()
  if (outages.length)
    edges.forEach((edge, i) => {
      const out = outages.find((o) => edge.change !== undefined && isOut(o, graph.t[edge.change]))
      if (!out) return
      flags.push([i, CLOSED])
      broken.set('central-edge:' + edge.sourceIndex, out)
    })

  const doors = new Map<string, DoorRule>()
  const shut = new Set<string>()
  const never = new Set<string>()
  for (const rule of rules.doors) {
    const tag = doorTag(rule)
    if (!tag) continue
    const state = doorState(rule, at)
    doors.set(tag, rule)
    if (state.open) continue
    if (state.why === 'emergency' || state.why === 'closed') never.add(tag)
    else shut.add(tag)
  }
  return {
    graph: packaged,
    /** Added links that do not fit the network, by their position in the file. */
    problems,
    /** Whether a trip can come out otherwise than the visitor's own. */
    changes: trace || add.length > 0 || areas.length > 0 || broken.size > 0 || never.size > 0 || shut.size > 0,
    limits: areas.length > 0 || broken.size > 0 || never.size > 0 || shut.size > 0,
    question(mode: ShutDoors) {
      const last = new Map<number, number>()
      const closed = [...flags]
      if (never.size || shut.size)
        edges.forEach((edge, i) => {
          const tags = tagsOf(edge)
          const count = tags.filter((tag) => shut.has(tag)).length
          if (tags.some((tag) => never.has(tag)) || (count && mode === 'shut')) closed.push([i, CLOSED])
          else if (count) last.set(i, count * LAST_RESORT)
        })
      return {
        closed: [CLOSED],
        patch: {
          add,
          spots: spots.stops.length ? spots : undefined,
          flags: closed,
          metres: [...new Set([...slow.keys(), ...last.keys()])].map((i): [number, number] => [
            i,
            edges[i].m + (slow.get(i) ?? 0) + (last.get(i) ?? 0),
          ]),
        },
      }
    },
    /** What a walk meets, by the ids of its edges. */
    meets(path: RoutePath, ends: readonly string[]) {
      const tags = new Set(path.edges.flatMap(({ id }) => tagsOf(byId.get(id)!)))
      const used = [path.nodes[0], path.nodes.at(-1)!].map(({ id }) => Number(id.replace('central:', '')))
      const beside = ends.flatMap((key, i) =>
        (graph.places.find((p) => p.key === key)?.doors ?? [])
          .filter(([v, door]) => v === used[i] && !tags.has(String(door)))
          .flatMap(([, door]) => doors.get(String(door)) ?? []),
      )
      return {
        metres: path.edges.reduce((sum, { id }) => sum + metres.get(id)!, 0),
        doors: [...tags].flatMap((tag) => doors.get(tag) ?? []),
        beside,
        through: [...new Set(path.edges.flatMap(({ id }) => within.get(id) ?? []))],
        broken: [...new Set(path.edges.flatMap(({ id }) => broken.get(id) ?? []))],
      }
    },
    /** Whether a person standing there would be inside a closed area. */
    closedAt({ key, floor, local }: Pick<Place, 'key' | 'floor' | 'local'>) {
      const stops = graph.places.find((p) => p.key === key)?.d ?? []
      return areas.find(
        (area) =>
          area.mode === 'closed' &&
          area.floor === floor &&
          (isInside(local, area.ring) ||
            (stops.length > 0 && stops.every((i) => isInside(planOf([graph.v[i][0], -graph.v[i][1]]), area.ring)))),
      )
    },
    /** A walk by an added link cannot be shorter than this, wherever its own ends are. */
    shortcut(a: Pick<Place, 'local'>, b: Pick<Place, 'local'>) {
      const away = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1])
      return Math.min(
        Infinity,
        ...rules.links.map(({ from, to }) =>
          Math.min(away(a.local, from) + away(to, b.local), away(a.local, to) + away(from, b.local)),
        ),
      )
    },
  }
}
export type RuledGraph = ReturnType<typeof ruledGraph>

const same = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) =>
  a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 0.001)

/** The visitor's directions, under the rules. */
export function ruledDirections(
  view: Pick<Visitor, 'directions'>,
  worker: RouteWorker,
  ruled: RuledGraph,
  doors: ShutDoors,
  labelOf: (key: string) => string | undefined,
): Pick<Visitor, 'directions'> {
  if (!ruled.changes) return view
  const { closed, patch } = ruled.question(doors)
  const text = patchWorker(worker.text, ruled.graph, patch)
  return {
    async directions(from: string, to: string, profile: Profile, signal: AbortSignal): Promise<RuledTrip> {
      const [own, answer] = await Promise.all([
        view.directions(from, to, profile, signal).then(
          (trip) => ({ trip }),
          (error: unknown) => ({ error }),
        ),
        (
          worker.run(text, { from, to, mode: profile, closed, avoidSills: false }, signal) as Promise<
            { path: RoutePath } | { error: string }
          >
        ).catch(() => undefined),
      ])
      signal.throwIfAborted()
      const trip = 'trip' in own ? own.trip : undefined
      // Without a copy to ask, the visitor's own trip is still a good one, but nobody has checked it.
      if (!answer && trip) return ruled.limits ? { ...trip, warnings: [...trip.warnings, UNCHECKED] } : trip
      if (!answer || 'error' in answer) {
        if (trip && !ruled.limits) return trip
        throw 'error' in own ? own.error : Error('There is no way open between these two places.')
      }
      const { path } = answer
      const { metres, ...met } = ruled.meets(path, [from, to])
      const extra = path.metres - metres
      const points = path.edges.length
        ? path.edges.flatMap((e, i) => e.pointsFeet.slice(i ? 1 : 0))
        : [path.nodes[0].pointFeet]
      const line = points.map(planOf)
      if (trip && same(line, trip.line)) return { ...trip, path, walked: path, ...met, extra }
      const name = (key: string) => labelOf(key) ?? 'the room'
      return {
        line,
        metres,
        warnings: [...path.warnings, ...(profile === 'strict' ? ['Avoiding mapped raised sills.'] : [])],
        steps: writeSteps(path, name(from), name(to)),
        path,
        walked: path,
        ...met,
        extra,
        // The visitor can only show a walk it found itself.
        show() {},
      }
    },
  }
}
