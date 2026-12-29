/**
 * Where an indoor trip runs on each floor. The visitor's directions give one line across every floor
 * and the steps' words; its route worker, asked the same question, also says which level each point is
 * on. The two must agree point for point before any of it is used.
 */
import { runIndoorWorker } from '@pgmaps/geo-toolkit/indoor'
import type { Floor, Trip } from './campus'
import ground from './campus-ground.json'
import type { IndoorLeg, Journey } from './campusJourney'
import { connections, type FacilitySection } from './facilityRoutes'
import { storeyElevation, type FloorLine, type Storey } from './mapFloors'

type Point = [number, number, number]
export interface WorkerPath {
  nodes: { levelId: number; building: string }[]
  edges: { kind: string; connectorId?: string | null; pointsFeet: Point[] }[]
}
type Answer = { path: WorkerPath } | { error: string }

/** The main building's levels under the floor a visitor knows them by (`campus-link.ts`, OpenIndoorMaps). */
export const levelFloors: Record<number, Floor> = {
  1450417: '1',
  311: '1',
  1487816: '1',
  1425915: '1',
  694: '2',
  400176: '3',
  1487353: '3',
  402367: '4',
  2295121: 'B',
}
const climbing = new Set(['stairs', 'local-steps', 'ramp', 'elevator', 'escalator'])

/** In the drawing's own metres: x, z down the plan, and height above the floor's zero. */
export interface TripShape {
  floors: FloorLine[]
  /** By step. A step whose place cannot be told is given its floor's whole stretch. */
  steps: (FloorLine | undefined)[]
}

const signed = ([ax, ay]: number[], [bx, by]: number[]) =>
  (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI

/**
 * The turns a person is told about on one walk, as point index and degrees (positive is left). The
 * thresholds are OpenIndoorMaps' own (`NAVIGATION_STEP_RULES`), since its words are what they must match.
 */
export function turnsAlong(points: readonly Point[], enters: readonly number[] = []) {
  const legs: { at: number; way: [number, number]; metres: number }[] = []
  for (let i = 1; i < points.length; i++) {
    const way: [number, number] = [points[i][0] - points[i - 1][0], points[i - 1][1] - points[i][1]]
    const metres = Math.hypot(...way)
    if (metres <= 1e-6) continue
    const last = legs.at(-1)
    // Doors cut a straight corridor into many short legs: one heading is one leg.
    if (last && !enters.includes(i - 1) && Math.abs(signed(last.way, way)) < 0.01) {
      last.way = [last.way[0] + way[0], last.way[1] + way[1]]
      last.metres += metres
    } else legs.push({ at: i - 1, way, metres })
  }
  const bends: { leg: number; heading: number; degrees: number }[] = []
  let heading: [number, number] | undefined
  let start = 0
  legs.forEach(({ way, metres }, i) => {
    if (!heading) {
      if (metres < 0.5) return
    } else {
      if (metres < 2) return
      const degrees = signed(heading, way)
      const last = bends.at(-1)
      const between = last ? legs.slice(last.heading, start).reduce((sum, leg) => sum + leg.metres, 0) : Infinity
      if (Math.abs(degrees) >= 5) {
        // Bends on either side of a building's threshold are told apart.
        const parted = last && legs.slice(last.leg + 1, start + 1).some((leg) => enters.includes(leg.at))
        if (last && !parted && between < 4 && (Math.abs(last.degrees) < 60 || Math.abs(degrees) < 60)) {
          last.degrees = ((last.degrees + degrees + 540) % 360) - 180
          last.heading = i
        } else bends.push({ leg: start, heading: i, degrees })
      }
    }
    heading = way
    start = i + 1
  })
  return bends.filter((b) => Math.abs(b.degrees) >= 30).map((b) => ({ at: legs[b.leg].at, degrees: b.degrees }))
}

const turnWords = (degrees: number) => {
  if (Math.abs(degrees) > 150) return 'Turn around'
  return (Math.abs(degrees) < 60 ? 'Bear ' : 'Turn ') + (degrees > 0 ? 'left' : 'right')
}

/** Metres either side of a corner that are still that corner. */
const SAME_CORNER = 0.02

/**
 * Where each step starts, measured along the walk by the lengths the visitor gives. Its metres are on the
 * ground and the line is in the drawing's, about 0.1% shorter, so the two are compared at one scale.
 * Nothing when a length is missing, the totals disagree or a step would start between corners: a place is
 * never estimated.
 */
function measuredStarts(points: readonly Point[], metres: readonly (number | undefined)[]) {
  const along = [0]
  for (let i = 1; i < points.length; i++)
    along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const total = metres.reduce<number>((sum, m) => sum + (m ?? NaN), 0)
  const drawn = along.at(-1)!
  const scale = total ? drawn / total : drawn < SAME_CORNER ? 1 : 0
  if (!(Math.abs(scale - 1) < 0.005)) return undefined
  const starts: number[] = []
  let walked = 0
  for (const length of metres) {
    const at = along.findIndex((d) => Math.abs(d - walked * scale) < SAME_CORNER)
    if (at < 0) return undefined
    starts.push(at)
    walked += length!
  }
  return starts
}

export function readShape(path: WorkerPath, trip: Pick<Trip, 'line' | 'steps'>): TripShape | undefined {
  const { nodes, edges } = path
  const count = edges.reduce((n, e, i) => n + e.pointsFeet.length - (i ? 1 : 0), 0)
  if (!edges.length || nodes.length !== edges.length + 1 || count !== trip.line.length) return undefined
  const floors = nodes.map((n) => levelFloors[n.levelId])
  if (floors.some((f) => !f)) return undefined
  const points: Point[] = []
  // Stretches of walking and the climbs between them, as ranges of points.
  const runs: { climb: boolean; floor: Floor; from: number; to: number }[] = []
  const enters: { building: string; at: number }[] = []
  edges.forEach((edge, i) => {
    const from = Math.max(0, points.length - 1)
    const climb = climbing.has(edge.kind)
    for (const [n, [, , z]] of edge.pointsFeet.entries()) {
      if (i && !n) continue
      const [x, down] = trip.line[points.length]
      // Feet above the model's zero, where `floor1` stands; a hand's breadth clear of the floor.
      // The top of a climb is on the floor it reaches, where the next walk starts.
      const floor = floors[n === edge.pointsFeet.length - 1 ? i + 1 : i]
      const height = ground.floor1 + z * 0.3048 + 0.1 - storeyElevation(floor)
      points.push([x, down, height])
    }
    if (nodes[i + 1].building !== nodes[i].building)
      enters.push({ building: nodes[i + 1].building, at: points.length - 1 })
    const last = runs.at(-1)
    if (last && last.climb === climb && last.floor === floors[i] && (climb || floors[i] === floors[i + 1]))
      last.to = points.length - 1
    else runs.push({ climb, floor: floors[i], from, to: points.length - 1 })
  })
  const piece = (floor: Floor, from: number, to: number): FloorLine => ({
    storey: floor,
    points: points.slice(from, to + 1),
  })
  // A floor's whole stretch, its short steps up and down included.
  const stretches: { floor: Floor; from: number; to: number }[] = []
  edges.reduce((at, edge, i) => {
    const to = at + edge.pointsFeet.length - 1
    if (floors[i] === floors[i + 1]) {
      const last = stretches.at(-1)
      if (last && last.floor === floors[i] && last.to === at) last.to = to
      else stretches.push({ floor: floors[i], from: at, to })
    }
    return to
  }, 0)
  // A room can be right at the lift. Its floor still has the trip's own end on it, with nothing to walk.
  const end = points.length - 1
  if (stretches[0]?.floor !== floors[0]) stretches.unshift({ floor: floors[0], from: 0, to: 0 })
  if (stretches.at(-1)!.floor !== floors.at(-1)) stretches.push({ floor: floors.at(-1)!, from: end, to: end })
  const whole = (floor: Floor, near: number) => {
    const of = stretches.filter((s) => s.floor === floor)
    const here = of.find((s) => near >= s.from && near <= s.to) ?? of[0]
    return here && piece(floor, here.from, here.to)
  }

  // The steps, cut at each climb the way the walk is.
  const blocks: { climb: boolean; steps: number[] }[] = []
  trip.steps.forEach((step, i) => {
    const climb = /^Take /.test(step.message)
    const last = blocks.at(-1)
    if (last && last.climb === climb) last.steps.push(i)
    else blocks.push({ climb, steps: [i] })
  })
  const merged = runs.reduce<typeof runs>((all, run) => {
    const last = all.at(-1)
    if (last && last.climb === run.climb) last.to = run.to
    else all.push({ ...run })
    return all
  }, [])
  if (merged.at(-1)!.climb && !blocks.at(-1)?.climb)
    merged.push({ climb: false, floor: floors.at(-1)!, from: end, to: end })
  const steps: TripShape['steps'] = trip.steps.map((s) => whole(s.floor, 0))
  const paired = merged.length === blocks.length && merged.every((run, i) => run.climb === blocks[i].climb)
  if (paired)
    blocks.forEach((block, b) => {
      const run = merged[b]
      if (block.climb) {
        for (const i of block.steps) steps[i] = piece(trip.steps[i].floor, Math.max(0, run.from - 1), run.from)
        return
      }
      for (const i of block.steps) steps[i] = whole(trip.steps[i].floor, run.from)
      const place = (starts: readonly number[]) =>
        block.steps.forEach((i, n) => {
          const to = starts[n + 1] ?? run.to
          steps[i] = piece(trip.steps[i].floor, to === starts[n] ? Math.max(run.from, to - 1) : starts[n], to)
        })
      const measured = measuredStarts(
        points.slice(run.from, run.to + 1),
        block.steps.map((i) => trip.steps[i].metres),
      )
      if (measured) return place(measured.map((at) => run.from + at))
      const turns = turnsAlong(
        points.slice(run.from, run.to + 1),
        enters.map((e) => e.at - run.from),
      )
      const said = block.steps.filter((i) => /^(Turn|Bear) /.test(trip.steps[i].message))
      // Only when every turn said is a turn found, in order and the same way.
      if (
        said.length !== turns.length ||
        said.some((i, n) => !trip.steps[i].message.startsWith(turnWords(turns[n].degrees)))
      )
        return
      const starts: number[] = []
      for (const i of block.steps) {
        const { message } = trip.steps[i]
        const turn = said.indexOf(i)
        const building = /^Continue into building (\w+)/.exec(message)?.[1]
        const at =
          turn >= 0
            ? run.from + turns[turn].at
            : building
              ? enters.find((e) => e.building === building && e.at >= (starts.at(-1) ?? run.from) && e.at <= run.to)?.at
              : /^Arrive/.test(message)
                ? run.to
                : starts.length
                  ? undefined
                  : run.from
        if (at === undefined || at < (starts.at(-1) ?? run.from)) return
        starts.push(at)
      }
      place(starts)
    })
  return { floors: stretches.map((s) => piece(s.floor, s.from, s.to)), steps }
}

/** The leg with its floors, or nothing when the worker is missing or answers differently. */
export async function tripShape(worker: string | undefined, leg: IndoorLeg, signal: AbortSignal) {
  if (leg.trip.path) return readShape(leg.trip.path, leg.trip)
  if (!worker) return undefined
  try {
    const answer = await runIndoorWorker<object, Answer>(
      () => new Worker(worker, { type: 'module' }),
      { from: leg.from, to: leg.to, mode: leg.profile, closed: [], avoidSills: false },
      signal,
    )
    return 'path' in answer ? readShape(answer.path, leg.trip) : undefined
  } catch {
    signal.throwIfAborted()
    return undefined
  }
}

type StepLine = FloorLine & { arrival?: FloorLine }
/** A whole journey as the floors draw it: by step, in the order it is walked. */
export interface JourneyFloors {
  /** Each unbroken stretch on one floor. */
  stretches: FloorLine[]
  /** Door passages on the slab, kept out of the sequence of floor transfers. */
  thresholds: FloorLine[]
  steps: (StepLine | undefined)[]
  start?: FloorLine
  end?: FloorLine
}

const STAND = 0.1
export async function journeyFloors(
  journey: Pick<Journey, 'steps'>,
  worker: string | undefined,
  signal: AbortSignal,
): Promise<JourneyFloors> {
  const legs = [...new Set(journey.steps.flatMap((s) => (s.indoor ? [s.indoor.leg] : [])))]
  const shapes = new Map(
    await Promise.all(legs.map(async (leg) => [leg, await tripShape(worker, leg, signal)] as const)),
  )
  const stretches: FloorLine[] = []
  const drawn = new Set<IndoorLeg>()
  function addPath({ level, points, rise }: FacilitySection): FloorLine {
    const line: FloorLine = {
      storey: level,
      points: points.map(([x, z], i) => [x, z, STAND + (rise?.[i] ?? 0)]),
    }
    const last = stretches.at(-1)
    // Consecutive walks on one level have a common endpoint. Keep the
    // individual step intact when extending the line for the whole floor.
    if (last?.storey === level) last.points = [...last.points, ...line.points.slice(1)]
    else stretches.push({ ...line })
    return line
  }
  const steps = journey.steps.map((step): StepLine | undefined => {
    if (step.lower) {
      if (!step.arrival) stretches.push(step.lower)
      return step.arrival ? { ...step.lower, arrival: step.arrival } : step.lower
    }
    if (step.facility) {
      const { level, points, transfer, arrival } = step.facility
      if (points.length) {
        const line = addPath(step.facility)
        return arrival ? { ...line, arrival: addPath(arrival) } : line
      }
      const at = transfer ? connections(level).find((c) => c.id === transfer)?.at : undefined
      return at ? { storey: level, points: [[...at, STAND]] } : undefined
    }
    if (!step.indoor || !step.floor) return undefined
    const { leg, index } = step.indoor
    const shape = shapes.get(leg)
    const { line } = leg.trip
    // Without its levels, a leg that never leaves one floor still has its line; others have none to show.
    const single = leg.trip.steps.every((s) => s.floor === step.floor)
    const whole: FloorLine | undefined =
      single && line.length ? { storey: step.floor, points: line.map(([x, z]) => [x, z, STAND]) } : undefined
    if (!drawn.has(leg)) {
      drawn.add(leg)
      stretches.push(...(shape?.floors ?? (whole ? [whole] : [])))
    }
    return shape ? shape.steps[index] : whole
  })
  const inside = (step?: Journey['steps'][number]) => !!(step?.floor || step?.facility)
  return {
    stretches,
    thresholds: journey.steps.flatMap(({ crossing }) => (crossing?.threshold ? [crossing.threshold] : [])),
    steps,
    start: inside(journey.steps[0]) ? stretches[0] : undefined,
    end: inside(journey.steps.at(-1)) ? stretches.at(-1) : undefined,
  }
}

/** The floors a journey visits, for marking them in a list. */
export const visited = (floors?: JourneyFloors): ReadonlySet<Storey> =>
  new Set(floors && [...floors.stretches, ...floors.thresholds].map((s) => s.storey))
