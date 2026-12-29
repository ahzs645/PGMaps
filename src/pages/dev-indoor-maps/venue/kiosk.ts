/**
 * The campus's own trip planner for a screen that is not this page, such as a Dashbo kiosk. It runs beside the
 * packaged visitor and answers with the page's own steps, under the page's own rules and any closures its owner
 * adds, so a code scanned at step 3 opens the phone at the same step 3.
 *
 * `scripts/indoor-maps/pack-venue.mjs` bundles this file with the data it needs into the venue package, and adds
 * `drawRoute` to the visitor there. No DOM besides the worker it starts.
 */
import { runIndoorWorker } from '@pgmaps/geo-toolkit/indoor'
import type { Campus, Floor, StepGuide, Visitor } from '../campus'
import { usesOutdoorPaths, type CampusMapData } from '../campusJourney'
import { checkRules, outagesAt } from '../campusRules'
import { withLowerFloors } from '../lowerFloors'
import type { FloorLine, Storey } from '../mapFloors'
import { instructionRef } from '../instructionLink'
import { planTrip } from '../planTrip'
import { feetOf, planOf, readGraph } from '../routeGraph'
import { destination, routeParams } from '../routeLink'
import { withRoomNames } from '../roomNames'
import type { RouteWorker } from '../ruledRoute'
import { shippedRules } from '../shippedRules'
import type { StepMap } from '../stepMap'
import { levelFloors, type WorkerPath } from '../tripShape'
import { tripGuide, type GuideStep } from '../tripGuide'
import type { Walking } from '../walking'

export { comingDates, dateText, spansText, todayHours, weekRows } from '../hoursText'
export { isOpen, nextChange, writeCampusTime } from '../openHours'

export const SITE = 'https://pgmaps.ahmadjalil.com/dev/indoor-maps/'

type Point = [number, number, number]
export interface DrawnRoute {
  nodes: { levelId: number; building: string; pointFeet: Point }[]
  edges: { kind: string; pointsFeet: Point[] }[]
}
type DrawnStep = { levelId: number; pointsFeet: Point[] }
/** `bearing` puts a direction at the top of the step's view, in degrees clockwise from the top of the drawing. */
export type KioskGuide = StepGuide & { bearing?: number }
/** The mounted visitor, with the packaged way to show a walk it did not work out itself. */
export interface KioskView extends Pick<Visitor, 'directions'> {
  drawRoute?(path: DrawnRoute, steps: DrawnStep[]): { show(index?: number, guide?: KioskGuide): void }
  /** The same direction at the top of every other view. Left out, the drawing's own. */
  setBearing?(degrees?: number): void
}
export interface KioskAsk {
  view: KioskView
  from: string
  to: string
  avoidSteps?: boolean
  /** Lifts and stairs that are closed now, in the format of `out-of-service.json`. Items it cannot read are left out. */
  outages?: unknown
  at?: Date
}
export interface KioskStep {
  message: string
  metres?: number
  /** The floor it is on. Outdoors it has none. */
  floor?: Storey
  move: GuideStep
}
export interface KioskTrip {
  metres: number
  steps: KioskStep[]
  /** What to know before setting out, such as a door that locks soon. */
  notices: { tone: 'warning' | 'info'; text: string }[]
  /** Which way it sets off, in degrees clockwise from the top of the drawing. None when it starts with a lift. */
  sets?: number
  /** Part of it is outdoors, or in a building the visitor does not draw. */
  leaves: boolean
  show(index?: number, guide?: KioskGuide): void
  /** The same trip on a phone, open at a step. */
  link(index?: number): string
}

const floors: readonly unknown[] = ['B', '1', '2', '3', '4']
const main = (line: FloorLine | undefined): line is FloorLine & { storey: Floor } =>
  !!line && floors.includes(line.storey)

/** A line this long says which way it goes. A shorter one is a step out of a door. */
const CLEAR_METRES = 4
function setsOff(line: FloorLine | undefined): number | undefined {
  if (!line || line.points.length < 2) return undefined
  const [[x, z]] = line.points
  const far = line.points.find(([a, b]) => Math.hypot(a - x, b - z) >= CLEAR_METRES)
  if (!far) return undefined
  return (Math.round((Math.atan2(far[0] - x, z - far[1]) * 180) / Math.PI) + 360) % 360
}

/** The floors' lines as one route for the visitor to draw: a walk on each floor, and a jump between them. */
export function drawnRoute(
  stretches: readonly FloorLine[],
  paths: readonly WorkerPath[],
): { path: DrawnRoute; steps(line: FloorLine): DrawnStep } | undefined {
  const lines = stretches.filter(main).filter((line) => line.points.length)
  if (!lines.length) return undefined
  // Heights and level numbers are those of the walk it was drawn from.
  const known = paths.flatMap(({ nodes, edges }) =>
    edges.flatMap(({ pointsFeet }, i) =>
      pointsFeet.map((point, n) => {
        const { levelId, building } = nodes[n === pointsFeet.length - 1 ? i + 1 : i]
        return { point, plan: planOf(point), levelId, building }
      }),
    ),
  )
  const place = (storey: Storey, at: readonly number[]) => {
    let best: (typeof known)[number] | undefined
    let away = Infinity
    for (const item of known) {
      if (levelFloors[item.levelId] !== storey) continue
      const metres = Math.hypot(item.plan[0] - at[0], item.plan[1] - at[1])
      if (metres < away) [best, away] = [item, metres]
    }
    const [x, y] = feetOf([at[0], at[1]])
    const levelId = best?.levelId ?? Number(Object.entries(levelFloors).find(([, floor]) => floor === storey)![0])
    return { levelId, building: best?.building ?? '', pointFeet: [x, y, best?.point[2] ?? 0] as Point }
  }
  const nodes: DrawnRoute['nodes'] = []
  const edges: DrawnRoute['edges'] = []
  for (const { storey, points } of lines) {
    const placed = points.map((point) => place(storey, point))
    // One level for the whole line: a floor has several, all drawn on the one plan.
    const { levelId } = placed[0]
    if (nodes.length) {
      const { pointFeet } = nodes.at(-1)!
      edges.push({ kind: 'elevator', pointsFeet: [pointFeet, pointFeet] })
    }
    nodes.push({ ...placed[0], levelId }, { ...placed.at(-1)!, levelId })
    edges.push({ kind: 'walk', pointsFeet: placed.map((p) => p.pointFeet) })
  }
  return {
    path: { nodes, edges },
    steps(line) {
      const placed = line.points.map((point) => place(line.storey, point))
      return { levelId: placed[0].levelId, pointsFeet: placed.map((p) => p.pointFeet) }
    },
  }
}

export function kioskVenue({
  campus,
  worker,
  stepMap,
}: {
  campus: CampusMapData
  worker: RouteWorker
  stepMap: StepMap
}) {
  return {
    /** Whether it can start or end a trip. */
    knows: (key: string) => !!destination(campus, key),
    async plan(
      { view, from: a, to: b, avoidSteps = false, outages, at = new Date() }: KioskAsk,
      signal: AbortSignal,
    ): Promise<KioskTrip> {
      const [from, to] = [destination(campus, a), destination(campus, b)]
      if (!from || !to) throw Error('The map does not have this place.')
      const own = checkRules({ outages: { version: 1, outages: outages ?? [] } }).rules.outages
      const rules = {
        ...shippedRules,
        outages: [...shippedRules.outages, ...own.map((outage) => ({ ...outage, id: 'kiosk-' + outage.id }))],
      }
      const profile = avoidSteps ? 'nosteps' : 'walk'
      const outside = usesOutdoorPaths(from, to)
      const trip = await planTrip({ campus, view, from, to, profile, outside, rules, at, worker, stepMap }, signal)
      const legs = [...new Set(trip.steps.flatMap((s) => (s.indoor ? [s.indoor.leg.trip] : [])))]
      const drawn = drawnRoute(
        trip.floors.stretches,
        legs.flatMap((leg) => leg.path ?? []),
      )
      // Steps with no line on the visitor's floors, such as one outdoors, keep the view of the last one that has.
      const lines = trip.floors.steps.map((line) => (main(line) && line.points.length ? line : undefined))
      let last = lines.find(Boolean)
      const shown = lines.map((line) => (last = line ?? last))
      const route =
        drawn &&
        view.drawRoute?.(
          drawn.path,
          shown.map((line) => drawn.steps(line!)),
        )
      // The link has no dates, so it names only what is closed at the time.
      const out = outagesAt({ ...rules, outages: own }, at).map((outage) => outage.at)
      const moves = tripGuide(trip.steps, trip.floors)
      return {
        metres: trip.metres,
        steps: trip.steps.map((step, i) => ({
          message: step.message,
          metres: step.metres,
          floor: step.floor ?? step.facility?.level ?? trip.floors.steps[i]?.storey,
          move: moves[i],
        })),
        notices: [...trip.notices, ...trip.warnings.map((text) => ({ tone: 'info' as const, text }))],
        sets: setsOff(trip.floors.stretches[0]),
        leaves: trip.steps.some((step) => !step.floor),
        show: (index, guide) => (route ?? trip).show(index, guide),
        link: (index) =>
          SITE +
          '?' +
          routeParams('', {
            from,
            to,
            profile,
            via: false,
            excluded: new Set(),
            index,
            out,
            stepRef: index !== undefined && moves[index] ? instructionRef(moves, index) : undefined,
          }).toString(),
      }
    },
  }
}
export type KioskVenue = ReturnType<typeof kioskVenue>

/** The visitor's campus as directions need it. */
export const kioskCampus = (campus: Campus, network: Walking): CampusMapData => ({
  ...withRoomNames(withLowerFloors(campus)),
  network,
})
/** The packaged route worker, by its address and its text. */
export const kioskWorker = (url: string, text: string): RouteWorker => ({
  url,
  text,
  graph: readGraph(text),
  async run(copy, input, signal) {
    const script = URL.createObjectURL(new Blob([copy], { type: 'text/javascript' }))
    try {
      return await runIndoorWorker(() => new Worker(script, { type: 'module' }), input, signal)
    } finally {
      URL.revokeObjectURL(script)
    }
  },
})
