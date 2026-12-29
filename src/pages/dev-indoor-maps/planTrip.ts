/**
 * A whole trip at a given time, under a given set of rules: added links, door hours and blocked areas. The page
 * calls it with the rules it ships with, and an editor can call it with a draft of them to try a walk. No DOM.
 */
import { insideMetres, isInside } from './areaShape'
import { AccessCheckError } from './campus'
import { campusJourney, indoors, outdoorPoint, OUTDOORS_OPEN, type Journey, type Request } from './campusJourney'
import {
  areasAt,
  areaState,
  doorState,
  outagesAt,
  type CampusRules,
  type ClosedArea,
  type Closure,
  type DoorRule,
  type OutOfService,
  type Problem,
} from './campusRules'
import type { Entrance } from './entrances'
import { hallPlaceByKey } from './hallSpots'
import { intoCars, liftCars } from './liftCars'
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
import { tautFloors } from './tautLine'
import { journeyFloors, type JourneyFloors } from './tripShape'
import type { XY } from './walking'

export interface TripRequest extends Request {
  rules?: CampusRules
  /** When it is walked. Now, when left out. */
  at?: Date
  /** The packaged route worker. Active indoor restrictions require a checked walk. */
  worker?: RouteWorker
  /** Keep the way through the network of every indoor leg, to tell what a trip goes by. */
  trace?: boolean
  /** With it the indoor steps are made fewer and plainer. */
  stepMap?: StepMap
}
/** Something to know about doors and areas before setting out. A warning is about the way as it is now. */
export type TripNotice = { tone: 'warning' | 'info'; text: string }
export type PlannedTrip = Journey & {
  /** As drawn: pulled straight over open floor and carried on into the lifts. */
  floors: JourneyFloors
  /** The floors' lines as the network has them, which is what rules and other trips are held against. */
  walked: JourneyFloors['stretches']
  notices: TripNotice[]
}

/** A door that shuts within this long is said to. */
const SOON = 30 * 60_000
/** Less than this inside is the edge of an area, not a way through it. */
const SLIVER = 0.05

const keysOf = (...places: Request['from'][]) => places.flatMap((place) => (indoors(place) ? place.key : []))
const capital = (words: string) => words[0].toUpperCase() + words.slice(1)
const until = (moment: Date | undefined, at: Date) => (moment ? ' until ' + timeText(moment, at) : '')
/** "Library stairs is closed until the end of 4 January: new carpet." */
function whileText(name: string, is: string, item: Closure & Pick<ClosedArea, 'hours'>, at: Date) {
  const end = areaState(item, at).until
  const lastDay = item.to && !item.to.includes('T') && !item.hours ? ' until the end of ' + dayText(item.to) : undefined
  return `${capital(name)}${is}${lastDay ?? until(end, at)}${item.reason ? ': ' + item.reason.replace(/\.$/, '') : ''}.`
}
export const areaText = (area: ClosedArea, at: Date, is = area.mode === 'closed' ? ' is closed' : ' is best avoided') =>
  whileText(area.name, is, area, at)
export const outageText = (outage: OutOfService, at: Date) =>
  outage.source === 'visitor' && outage.id.startsWith('trip-')
    ? 'You chose to avoid ' + outage.name + ' for this trip.'
    : outage.source === 'trip link' && outage.id.startsWith('link-')
      ? 'This link avoids ' + outage.name + '.'
      : whileText(outage.name, ' is out of service', outage, at)
/** What a door is to somebody there then, or nothing when it is open and stays so. */
export function doorNotice(rule: DoorRule, at: Date): TripNotice | undefined {
  const state = doorState(rule, at)
  const name = capital(rule.name)
  if (!state.open && state.why === 'closed')
    return { tone: 'warning', text: whileText(rule.name, ' is closed', rule.closed!, at) }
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
  const closes =
    rule.closed?.from &&
    !doorState(rule, state.until).open &&
    doorState({ ...rule, closed: undefined }, state.until).open
  if (closes) return { tone: 'info', text: `${name} closes at ${time}.` }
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
          extra =
            state.why === 'emergency' || state.why === 'closed' || doors === 'shut' ? 'closed' : extra + LAST_RESORT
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

const pathsOf = (journey: Journey) =>
  [...new Set(journey.steps.flatMap((s) => (s.indoor ? [s.indoor.leg.trip as RuledTrip] : [])))].flatMap(
    ({ walked }) => walked ?? [],
  )
/** Whether a trip rides a lift, or takes stairs, that the packaged network does not have: the basements' and labs'. */
function climbsBy({ steps, floors }: Journey & { floors: JourneyFloors }, { at }: OutOfService) {
  const own = steps.filter((step) => !step.indoor).map((step) => step.message.toLowerCase())
  if ('stairs' in at) {
    const [, building, title] = /^(11|14) (.+)$/.exec(at.stairs) ?? []
    return own.some((message) =>
      message.startsWith(`take ${building ? 'the ' + title : at.stairs + ' stairs'}`.toLowerCase()),
    )
  }
  if (own.some((message) => message.startsWith('take the ' + at.lift.toLowerCase()))) return true
  const doors = liftCars.filter((row) => row.lift === at.lift && row.at)
  const by = (line: JourneyFloors['stretches'][number], end: 0 | -1) => {
    const tip = line.points.at(end)!
    return doors.some((d) => d.floors.includes(line.storey) && Math.hypot(d.at![0] - tip[0], d.at![1] - tip[1]) < 0.5)
  }
  const { stretches } = floors
  return stretches.some(
    (line, i) => i > 0 && stretches[i - 1].storey !== line.storey && by(stretches[i - 1], -1) && by(line, 0),
  )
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
    trace,
  } = request
  const limits = outdoorLimits(campus, rules, at)
  const ends = keysOf(from, to)
  const ruled = worker && ruledGraph(worker.graph, rules, at, trace, ends)
  const outages = outagesAt(rules, at)
  const out: NonNullable<Request['limits']>['out'] = (climb) =>
    outages.some((o) => Object.entries(o.at).join() === Object.entries(climb).join())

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
            ? ruledDirections(
                view,
                worker,
                graph,
                doors,
                (key) => (campus.directory.get(key) ?? hallPlaceByKey(key))?.name,
              )
            : view,
        limits: over.limits ?? { entrance: limits.entrance(doors), shortcut: ruled?.shortcut ?? (() => Infinity), out },
      },
      signal,
    )
    return { ...journey, floors: await journeyFloors(journey, worker?.url, signal) }
  }
  const refuse = (because: readonly string[]) =>
    Error(`There is no way open from ${from.name} to ${to.name}. ` + because.join(' '))

  let shut = false
  const trip = await plan('shut')
    .catch((error: unknown) => {
      signal.throwIfAborted()
      if (error instanceof AccessCheckError || !limits.anyShut) throw error
      shut = true
      return plan('last')
    })
    .catch(async (error: unknown) => {
      signal.throwIfAborted()
      if (error instanceof AccessCheckError) throw error
      const shutFor = (rule: DoorRule) => {
        const state = doorState(rule, at)
        return !state.open && state.why === 'closed'
      }
      if (!limits.closed.length && !outages.length && !rules.doors.some(shutFor)) throw error
      // Say what is in the way, if anything is: what the shortest way has to go through.
      const open: CampusRules = {
        ...rules,
        areas: rules.areas.map((area) => (area.mode === 'closed' ? { ...area, mode: 'avoid' } : area)),
        doors: rules.doors.filter((rule) => !shutFor(rule)),
        outages: [],
      }
      const free = outdoorLimits(campus, open, at)
      const other = await plan(
        'last',
        {
          campus: { ...campus, network: free.network },
          limits: { entrance: free.entrance('last'), shortcut: ruled?.shortcut ?? (() => Infinity) },
        },
        worker && ruledGraph(worker.graph, open, at, true, ends),
      )
      const met = [
        ...limits
          .met(other)
          .filter((area) => area.mode === 'closed')
          .map((area) => areaText(area, at)),
        ...closedOn(other, limits, ruled, outages)
          .doors.filter(shutFor)
          .map((rule) => doorNotice(rule, at)!.text),
        ...closedOn(other, limits, ruled, outages).outages.map((outage) => outageText(outage, at)),
      ]
      throw met.length ? refuse(met) : error
    })
  const met = limits.met(trip)
  const crossed = met.filter((area) => area.mode === 'closed')
  if (crossed.length) throw refuse(crossed.map((area) => areaText(area, at)))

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
  // Even two outdoor stops may connect only through a hallway. A purely outdoor walk
  // remains usable without the indoor worker.
  if (!worker && (ends.length || trip.steps.some((step) => step.indoor))) {
    const doors = rules.doors.filter(doorTag)
    if (
      outages.length ||
      doors.some((door) => !doorState(door, at).open) ||
      areasAt(rules, at).some((area) => area.floor !== 'outdoors')
    )
      throw new AccessCheckError()
    if (doors.length) notices.push({ tone: 'info', text: 'Door hours could not be checked for this trip.' })
  }

  const planned = { ...trip, walked: trip.floors.stretches, notices }
  if (!stepMap) return { ...planned, floors: pairedLandings(planned.steps, intoCars(planned.floors)) }
  const areas = areasAt(rules, at)
  const taut = tautFloors(
    planned.floors,
    stepMap,
    (storey, ...piece) => !areas.some((area) => area.floor === storey && insideMetres(piece, area.ring) > 0),
  )
  const plain = plainJourney(planned, stepMap, { forks: campus.network.forks, to: to.name, taut })
  const { overview } = plain
  return {
    ...plain,
    overview: overview && { ...overview, indoor: overview.indoor.map((line) => taut.outdoors(line, outdoorPoint())) },
    floors: pairedLandings(plain.steps, intoCars(taut.draw(plain.floors))),
  }
}

/** The main visitor puts the exit of a transfer at the start of the following instruction.
 * Show that actual segment on arrival. Keep explicit landings from the lab, basement and Sport Centre. */
function pairedLandings(said: Journey['steps'], floors: JourneyFloors): JourneyFloors {
  const steps = floors.steps.map((line, index) => {
    if (!line || line.arrival || !line.points.length) return line
    const step = said[index]
    const next = floors.steps[index + 1]
    if (
      !step?.indoor ||
      !/^Take /.test(step.message) ||
      !next?.points.length ||
      next.storey === line.storey ||
      next.storey !== said[index + 1]?.floor ||
      step.indoor.leg !== said[index + 1].indoor?.leg
    )
      return line
    return { ...line, arrival: { storey: next.storey, points: next.points.slice(0, 2) } }
  })
  return { ...floors, steps }
}

/** The doors with a rule and the lifts out of service that a trip, asked for with `trace`, goes by. */
function closedOn(
  journey: Journey & { floors: JourneyFloors },
  limits: ReturnType<typeof outdoorLimits>,
  ruled: ReturnType<typeof ruledGraph> | undefined,
  outages: readonly OutOfService[],
) {
  const met = pathsOf(journey).flatMap((path) => ruled?.meets(path, []) ?? [])
  const entrances = journey.steps.flatMap(({ crossing }) => (crossing ? limits.doorAt('entrance', crossing.room) : []))
  const broken = new Set(met.flatMap((m) => m.broken))
  return {
    doors: [...new Set([...met.flatMap((m) => m.doors), ...entrances])],
    outages: outages.filter((outage) => broken.has(outage) || climbsBy(journey, outage)),
  }
}

/** What changed a trip: how much longer it is than with every door open, and the rules that the usual way meets. */
export interface OtherWay {
  /** Nothing where the trip is the usual one, or there is none at all. */
  longer?: number
  because: { kind: 'door' | 'area' | 'outage'; id: string; text: string }[]
}
/** The same trip as if no door were shut, no area blocked and no lift out of service, and what of these it meets. */
export async function otherWay(
  request: TripRequest,
  trip: Pick<PlannedTrip, 'metres' | 'walked' | 'overview'> | undefined,
  signal: AbortSignal,
): Promise<OtherWay> {
  const { rules = { links: [], doors: [], areas: [] }, at = new Date(), worker, campus } = request
  const usual = await planTrip(
    { ...request, rules: { links: rules.links, doors: [], areas: [] }, at, trace: true, stepMap: undefined },
    signal,
  )
  const line = ({ walked, overview }: Pick<PlannedTrip, 'walked' | 'overview'>) =>
    JSON.stringify([walked.map((s) => [s.storey, s.points]), overview?.drawnWalks.map((w) => w.points)])
  if (trip && line(trip) === line(usual)) return { because: [] }
  const limits = outdoorLimits(campus, rules, at)
  const met = closedOn(
    { ...usual, floors: { ...usual.floors, stretches: usual.walked } },
    limits,
    worker && ruledGraph(worker.graph, rules, at, false, keysOf(request.from, request.to)),
    outagesAt(rules, at),
  )
  return {
    longer: trip && trip.metres - usual.metres,
    because: [
      ...met.doors.flatMap((rule) => {
        const notice = doorNotice(rule, at)
        return notice?.tone === 'warning' ? [{ kind: 'door' as const, id: rule.id, text: notice.text }] : []
      }),
      ...limits.met(usual).map((area) => ({ kind: 'area' as const, id: area.id, text: areaText(area, at) })),
      ...met.outages.map((o) => ({ kind: 'outage' as const, id: o.id, text: outageText(o, at) })),
    ],
  }
}

/** Added links that do not fit the packaged network, for an editor to show beside the file's own problems. */
export const linksThatDoNotFit = (worker: RouteWorker, rules: CampusRules, at = new Date()): Problem[] =>
  ruledGraph(worker.graph, rules, at).problems
