/**
 * A whole trip at a given time, under a given set of rules: added links, door hours and blocked areas. The page
 * calls it with the rules it ships with, and an editor can call it with a draft of them to try a walk. No DOM.
 */
import { insideMetres, isInside } from './areaShape'
import { campusJourney, indoors, OUTDOORS_OPEN, type Journey, type Request } from './campusJourney'
import {
  areasAt,
  areaState,
  doorState,
  type CampusRules,
  type ClosedArea,
  type DoorRule,
  type Problem,
} from './campusRules'
import type { Entrance } from './entrances'
import { intoCars } from './liftCars'
import { dayText, timeText } from './openHours'
import { plainJourney } from './plainJourney'
import {
  AVOID,
  doorTag,
  LAST_RESORT,
  ruledDirections,
  ruledGraph,
  type RouteWorker,
  type RuledTrip,
  type ShutDoors,
} from './ruledRoute'
import type { StepMap } from './stepMap'
import { journeyFloors, type JourneyFloors } from './tripShape'
import type { XY } from './walking'

export interface TripRequest extends Request {
  rules?: CampusRules
  /** When it is walked. Now, when left out. */
  at?: Date
  /** The packaged route worker. Without it no rule about the indoors can be kept, and the notices say so. */
  worker?: RouteWorker
  /** With it the indoor steps are made fewer and plainer. */
  stepMap?: StepMap
}
/** Something to know about doors and areas before setting out. A warning is about the way as it is now. */
export type TripNotice = { tone: 'warning' | 'info'; text: string }
export type PlannedTrip = Journey & { floors: JourneyFloors; notices: TripNotice[] }

/** A door that shuts within this long is said to. */
const SOON = 30 * 60_000
/** Less than this inside is the edge of an area, not a way through it. */
const SLIVER = 0.05

const capital = (words: string) => words[0].toUpperCase() + words.slice(1)
const until = (moment: Date | undefined, at: Date) => (moment ? ' until ' + timeText(moment, at) : '')
/** "Library stairs is closed until the end of 4 January: new carpet." */
export function areaText(area: ClosedArea, at: Date, is = area.mode === 'closed' ? ' is closed' : ' is best avoided') {
  const end = areaState(area, at).until
  const lastDay = area.to && !area.to.includes('T') && !area.hours ? ' until the end of ' + dayText(area.to) : undefined
  return `${capital(area.name)}${is}${lastDay ?? until(end, at)}${area.reason ? ': ' + area.reason.replace(/\.$/, '') : ''}.`
}
/** What a door is to somebody there then, or nothing when it is open and stays so. */
export function doorNotice(rule: DoorRule, at: Date): TripNotice | undefined {
  const state = doorState(rule, at)
  const name = capital(rule.name)
  if (!state.open)
    return {
      tone: 'warning',
      text:
        state.why === 'fob'
          ? `${name} needs a fob${until(state.until, at)}.`
          : state.why === 'emergency'
            ? `${name} is for emergencies only.`
            : `${name} is locked${until(state.until, at)}.`,
    }
  if (!state.until || state.until.getTime() - at.getTime() > SOON) return undefined
  const time = timeText(state.until, at)
  return { tone: 'info', text: `${name} ${rule.access === 'fob' ? 'needs a fob from' : 'locks at'} ${time}.` }
}

/** Entrances and outdoor paths under the rules. */
function outdoorLimits({ network }: Request['campus'], rules: CampusRules, at: Date) {
  const { x_m_per_degree: mx, y_m_per_degree: my } = network.walks.projection
  const flat = (points: readonly XY[]) => points.map(([x, y]): XY => [x * mx, y * my])
  const areas = areasAt(rules, at)
  const outside = areas.filter((a) => a.floor === 'outdoors').map((area) => ({ area, ring: flat(area.ring) }))
  const inside = (line: readonly XY[], mode: ClosedArea['mode']) => {
    if (!outside.length) return 0
    const points = flat(line)
    return outside.reduce((sum, { area, ring }) => sum + (area.mode === mode ? insideMetres(points, ring) : 0), 0)
  }
  const doorAt = (kind: 'entrance' | 'room', number: string) =>
    rules.doors.filter((rule) => kind in rule.at && Object.values(rule.at)[0] === number)
  return {
    network: outside.length
      ? {
          ...network,
          walkBetween: network.limited(
            (line) => inside(line, 'closed') > SLIVER,
            (line) => inside(line, 'avoid') * (AVOID - 1),
          ) as typeof network.walkBetween,
        }
      : network,
    doorAt,
    entrance(doors: ShutDoors) {
      const known = new Map<string, number | 'closed'>()
      return ({ room, floor, x, z, approach, transfer }: Entrance): number | 'closed' => {
        const before = known.get(room)
        if (before !== undefined) return before
        let extra: number | 'closed' = inside(approach, 'avoid') * (AVOID - 1)
        const shut = areas.some(
          (area) =>
            area.mode === 'closed' &&
            ((area.floor === floor && isInside([x, z], area.ring)) ||
              transfer.some(({ line }) => line.storey === area.floor && insideMetres(line.points, area.ring) > SLIVER)),
        )
        if (shut || inside(approach, 'closed') > SLIVER) extra = 'closed'
        for (const rule of doorAt('entrance', room)) {
          const state = doorState(rule, at)
          if (state.open || extra === 'closed') continue
          extra = state.why === 'emergency' || doors === 'shut' ? 'closed' : extra + LAST_RESORT
        }
        known.set(room, extra)
        return extra
      }
    },
    /** The areas a finished trip goes through: also on plans that have no rules of their own. */
    met(journey: Journey & { floors: JourneyFloors }) {
      const { floors, overview } = journey
      const lines = [...floors.stretches, ...floors.thresholds]
      const walked = overview ? [...overview.drawnWalks, ...overview.approaches].map((w) => flat(w.points)) : []
      return areas.filter((area) => {
        if (area.floor !== 'outdoors')
          return lines.some((l) => l.storey === area.floor && insideMetres(l.points, area.ring) > 0)
        const { ring } = outside.find((o) => o.area === area)!
        return walked.some((points) => insideMetres(points, ring) > SLIVER)
      })
    },
    /** The closed area a person would start or end in. */
    around(place: Request['from']) {
      const closed = areas.filter((area) => area.mode === 'closed')
      if (indoors(place)) return closed.find((a) => a.floor === place.floor && isInside(place.local, a.ring))
      return closed.find((a) => a.floor === 'outdoors' && isInside(place.coordinate, a.ring))
    },
    anyShut: rules.doors.some((rule) => !('room' in rule.at) && !doorState(rule, at).open),
    closed: areas.filter((area) => area.mode === 'closed'),
  }
}

const doorsOf = (journey: Journey, which: 'doors' | 'beside') => {
  const trips = new Set(journey.steps.flatMap((s) => (s.indoor ? [s.indoor.leg.trip as RuledTrip] : [])))
  return [...trips].flatMap((trip) => trip[which] ?? [])
}

/**
 * The trip, or an error in words for the person who asked. A closed area is never crossed. A door that is shut
 * then is used only where there is no other way, and the notices say so first.
 */
export async function planTrip(request: TripRequest, signal: AbortSignal): Promise<PlannedTrip> {
  const {
    campus,
    view,
    from,
    to,
    worker,
    stepMap,
    at = new Date(),
    rules = { links: [], doors: [], areas: [] },
  } = request
  const limits = outdoorLimits(campus, rules, at)
  const ruled = worker && ruledGraph(worker.graph, rules, at)

  for (const place of [from, to]) {
    const area = limits.around(place) ?? (indoors(place) ? ruled?.closedAt(place) : undefined)
    if (area) throw Error(`${capital(place.name)} is inside a closed area. ${areaText(area, at)} Choose another place.`)
  }

  const plan = async (doors: ShutDoors, over: Partial<Request> = {}, graph = ruled) => {
    const journey = await campusJourney(
      {
        ...request,
        ...over,
        campus: over.campus ?? { ...campus, network: limits.network },
        view:
          worker && graph
            ? ruledDirections(view, worker, graph, doors, (key) => campus.directory.get(key)?.name)
            : view,
        limits: over.limits ?? { entrance: limits.entrance(doors), shortcut: ruled?.shortcut ?? (() => Infinity) },
      },
      signal,
    )
    return { ...journey, floors: await journeyFloors(journey, worker?.url, signal) }
  }
  const refuse = (areas: readonly ClosedArea[]) =>
    Error(`There is no way open from ${from.name} to ${to.name}. ` + areas.map((area) => areaText(area, at)).join(' '))

  let shut = false
  const trip = await plan('shut')
    .catch((error: unknown) => {
      signal.throwIfAborted()
      if (!limits.anyShut) throw error
      shut = true
      return plan('last')
    })
    .catch(async (error: unknown) => {
      signal.throwIfAborted()
      if (!limits.closed.length) throw error
      // Say which area is in the way, if one is: the ones that the shortest way has to go through.
      const open: CampusRules = { ...rules, areas: rules.areas.map((area) => ({ ...area, mode: 'avoid' })) }
      const free = outdoorLimits(campus, open, at)
      const other = await plan(
        'last',
        {
          campus: { ...campus, network: free.network },
          limits: { entrance: free.entrance('last'), shortcut: ruled?.shortcut ?? (() => Infinity) },
        },
        worker && ruledGraph(worker.graph, open, at),
      )
      const met = limits.met(other).filter((area) => area.mode === 'closed')
      throw met.length ? refuse(met) : error
    })
  const met = limits.met(trip)
  const crossed = met.filter((area) => area.mode === 'closed')
  if (crossed.length) throw refuse(crossed)

  const entrances = trip.steps.flatMap(({ crossing }) => (crossing ? limits.doorAt('entrance', crossing.room) : []))
  // The room's own door, which a trip to it stops in front of.
  const rooms = [from, to].flatMap((place) => limits.doorAt('room', place.name))
  const passed = [...new Set([...doorsOf(trip, 'doors'), ...entrances])]
  const notices: TripNotice[] = []
  for (const rule of passed) {
    const notice = doorNotice(rule, at)
    if (notice?.tone !== 'warning') {
      if (notice) notices.push(notice)
      continue
    }
    // Only a way outside is left to try, and only this trip can say that one is there.
    const outdoors =
      shut && !request.outside && request.profile === 'walk'
        ? await plan('shut', { outside: true }).then(
            () => true,
            () => false,
          )
        : false
    signal.throwIfAborted()
    notices.unshift({
      ...notice,
      text: `${notice.text} ${outdoors ? OUTDOORS_OPEN : 'There is no other way, so this trip goes through it.'}`,
    })
  }
  for (const rule of new Set([...rooms, ...doorsOf(trip, 'beside')])) {
    const notice = doorNotice(rule, at)
    if (notice) notices.unshift(notice)
  }
  for (const area of met)
    notices.push({ tone: 'info', text: 'This trip goes through an area to avoid. ' + areaText(area, at) })
  if (!worker && (rules.doors.some(doorTag) || areasAt(rules, at).some((area) => area.floor !== 'outdoors')))
    notices.push({ tone: 'info', text: 'Door hours and closed areas could not be checked for this trip.' })

  const planned = { ...trip, notices }
  const plain = stepMap ? plainJourney(planned, stepMap, { forks: campus.network.forks, to: to.name }) : planned
  return { ...plain, floors: intoCars(plain.floors) }
}

/** Added links that do not fit the packaged network, for an editor to show beside the file's own problems. */
export const linksThatDoNotFit = (worker: RouteWorker, rules: CampusRules, at = new Date()): Problem[] =>
  ruledGraph(worker.graph, rules, at).problems
