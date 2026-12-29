import { lowerHall } from './lowerFloors'
import { lowerJourney } from './lowerJourney'
import { storeyName, type FloorLine, type Storey } from './mapFloors'
import { outdoorLevels } from './outdoorVisibility'
import {
  destinations,
  entranceKey,
  facilityJourney,
  facilityName,
  facilityPlace,
  forestryStop,
  forestryNode,
  isFacility,
  labDoor,
  type FacilitySection,
  type FacilityStop,
} from './facilityRoutes'
export { forestryStop, forestryNode } from './facilityRoutes'
import { sportRoom, sportLabels, sportStop, sportTrail, approach as sportPath, sportGap } from './sportCentre'
import {
  entranceCandidates,
  entranceThreshold,
  minimumHallway,
  reviewEntrances,
  maxEntranceGap,
  type Entrance,
} from './entrances'
import { isBetween, isPassage } from './hiddenPlaces'
import { fitCampus, original, pixel, shellHash } from './alignment'
import { draftKey, readLocalDraft } from '../dev-georeference/drafts'
import { groundDistance, type FittedTransformation } from '../dev-georeference/transforms'
import { sortNotes } from './tripNotes'
import { distanceText, type Walking, type XY, type Stop } from './walking'
import {
  AccessCheckError,
  type Campus,
  type Floor,
  type Place,
  type Profile,
  type StepGuide,
  type Trip,
  type Visitor,
} from './campus'

export type CampusMapData = Campus & { network: Walking }
export type Destination = Place | Stop
/** Where a point of the floor plans is on the outdoor map. */
export function outdoorPoint() {
  const { forward } = fitCampus(initialDraft().draft?.project ?? original)
  return ([x, z]: XY): XY => forward(pixel(x, z))
}
export const indoors = (item?: Destination): item is Place => !!item && 'key' in item
export function searchCampus(campus: CampusMapData, query: string): Destination[] {
  const { choices, anchor, nameOf } = campus.network
  const q = query.trim().toLowerCase()
  const matches = choices
    .filter((id) => {
      const names = [nameOf(id), campus.network.walks.paths[id]?.originalName ?? ''].map((name) => name.toLowerCase())
      if (id.toLowerCase() === q || names.includes(q)) return true
      return !isBetween(nameOf(id)) && names.some((name) => name.includes(q))
    })
    .map(anchor)
  if (q && sportLabels.some((label) => label.toLowerCase().includes(q))) matches.unshift(sportStop)
  if (
    q &&
    ['11', 'Building 11', 'EFL', 'I.K. Barber Enhanced Forestry Laboratory'].some((label) =>
      label.toLowerCase().includes(q),
    )
  )
    matches.unshift(forestryStop(campus.network))
  const rooms = q
    ? destinations.flatMap((item) => {
        const code = item.id.startsWith('14') ? '14' : '11'
        const text = [item.id, item.name, facilityName(code), code === '11' ? 'efl' : 'nsc'].join(' ').toLowerCase()
        return text.includes(q) && (/\d/.test(q) || !isPassage({ description: item.name }))
          ? [facilityPlace(campus.network, item.id)!]
          : []
      })
    : []
  return [
    ...matches.slice(0, 4),
    ...rooms.slice(0, 5),
    ...campus.directory.search(query),
    ...rooms.slice(5),
    ...matches.slice(4),
  ]
}

// Show the same estimated walk-ups before starting a route. They are not
// selectable trail edges and never grant permission to enter a building.
export function doorwayLines(
  rows: Entrance[],
  network: Walking,
  pin: (stop: Stop) => XY = (s) => s.coordinate,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const lines = rows
    .filter((row) => row.gap <= maxEntranceGap)
    .map((row) => [...row.approach.slice(0, -1), pin(row.stop)])
  lines.push(sportPath, [labDoor, forestryStop(network).coordinate])
  return {
    type: 'FeatureCollection',
    features: lines.map((coordinates) => ({
      type: 'Feature',
      properties: { kind: 'approach' },
      geometry: { type: 'LineString', coordinates },
    })),
  }
}

export function initialDraft() {
  try {
    const draft = readLocalDraft(localStorage, draftKey(original.source))
    if (draft) fitCampus(draft.project)
    return { draft, warning: '' }
  } catch {
    return { draft: null, warning: 'Could not load a local alignment. Showing the original fit.' }
  }
}

/** One answer from the visitor, with the question it answers: `tripShape.ts` finds its floors from them. */
export type IndoorLeg = { from: string; to: string; profile: Profile; trip: Trip }
type Side = {
  lab?: boolean
  approach?: XY[]
  stop: Stop
  minimum?: number
  leg?: Trip
  ends?: [from: string, to: string]
  line: XY[]
  gap: number
  entrance?: Entrance
}
export type OutdoorLine = {
  points: XY[]
  /** Where it is drawn. None is every floor. */
  levels: Storey[]
  /** The floor to look at it on, where it runs above the ground or to a door upstairs. */
  opens?: Storey
  /** The sill and indoor part of an entrance, always ordered from the room outwards. */
  passage?: { threshold: FloorLine; exit: boolean }
}

export type Overview = {
  indoor: XY[][]
  walks: XY[][]
  /** Rounded lines for the map. The original walks supply the elevation profile. */
  drawnWalks: OutdoorLine[]
  /** Between the paths and the doors: walked and drawn as the rest, but with no ground profile. */
  approaches: OutdoorLine[]
  doors: { name: string; coordinate: XY; index: number; storey: Storey }[]
  sections: Record<number, OutdoorLine>
  extent: XY[]
  indoorMetres: number
  outsideMetres: number
}
type Step = {
  lower?: FloorLine
  arrival?: FloorLine
  facility?: FacilitySection
  message: string
  /** Across the ground, where it is known. */
  metres?: number
  crossing?: { direction: 'Enter' | 'Exit'; room: string; floor: Floor; building: string; threshold?: FloorLine }
  floor?: Floor
  /** Which indoor leg, and which of its steps, this is. */
  indoor?: { leg: IndoorLeg; index: number }
  visit?: (guide?: StepGuide) => void
}
export type Journey = {
  metres: number
  steps: Step[]
  warnings: string[]
  /** What whoever keeps the map should look into. Never shown to a visitor. */
  checks?: string[]
  overview?: Overview
  show: (index?: number, guide?: StepGuide) => void
}
export type Request = {
  view: Pick<Visitor, 'directions'>
  campus: CampusMapData
  from: Destination
  to: Destination
  profile: Profile
  lift?: boolean
  outside: boolean
  /** Prefer less outdoor exposure when ranking legal entrances. Never changes reported lengths or permissions. */
  shelter?: boolean
  excludedEntrances?: ReadonlySet<string>
  /** Our own rules, for the parts of a trip that the visitor's directions do not see (`planTrip.ts`). */
  limits?: {
    /** Metres an entrance counts for over its own length, or that nobody can use it. */
    entrance(entrance: Entrance): number | 'closed'
    /** No hallway walk between two places by a link we added is shorter than this. */
    shortcut(a: Place, b: Place): number
    /** Whether a lift, by its name, or stairs are out of service. */
    out?(climb: { lift: string } | { stairs: string }): boolean
  }
}
const extraOf = (req: Request, entrance?: Entrance) => {
  const extra = (entrance && req.limits?.entrance(entrance)) ?? 0
  return extra === 'closed' ? Infinity : extra
}
/** The least a hallway walk can measure. Only for ranking: the walk itself is always asked for. */
const leastHallway = (req: Request, a: Place, b: Place, room: string) =>
  Math.min(minimumHallway(req.campus.network, a.key, room), req.limits?.shortcut(a, b) ?? Infinity)

function sides(req: Request, start: boolean, entrances: Entrance[]): Side[] {
  const place = start ? req.from : req.to
  if (isFacility(place) && place.facility === '11') {
    const { network } = req.campus
    const stop = forestryStop(network)
    const gap = groundDistance(stop.coordinate, labDoor)
    if (
      !(gap <= maxEntranceGap) ||
      !network.walks.edges.some((e) => e.sourceRoute === 'L16' && (e.from === forestryNode || e.to === forestryNode))
    )
      throw Error('Recheck the L16 connection to the lab lobby.')
    return [
      { stop, line: [], lab: true, gap, approach: start ? [labDoor, stop.coordinate] : [stop.coordinate, labDoor] },
    ]
  }
  if (!indoors(place) && (place.id === sportRoom || isFacility(place))) {
    if (req.excludedEntrances?.has(sportRoom))
      throw Error('The Sport Centre approach is excluded. Review Building 14 to enable it.')
    return [
      {
        stop: sportTrail(req.campus.network),
        line: [],
        gap: sportGap,
        approach: start ? [...sportPath].reverse() : sportPath,
      },
    ]
  }
  if (!indoors(place)) return [{ stop: place, line: [], gap: 0 }]
  const results: Side[] = []
  const local = entrances.filter((e) => e.localKeys?.includes(place.key))
  for (const entrance of entrances) {
    if (local.length ? !local.includes(entrance) : entrance.localKeys) continue
    const { room, door, stop, gap, hallTip } = entrance
    if (req.excludedEntrances?.has(room) || !(gap <= maxEntranceGap) || extraOf(req, entrance) === Infinity) continue
    // A walk to the entrance itself has no hallway leg.
    if (door.key === place.key) results.push({ entrance, stop, gap, line: [hallTip] })
    else {
      const ends: Side['ends'] = start ? [place.key, door.key] : [door.key, place.key]
      results.push({
        entrance,
        ends,
        line: [],
        stop,
        gap,
        minimum: leastHallway(req, place, door, room),
      })
    }
  }
  return results
}

// Resolve only a competitive hallway leg. Never use an estimate as a route.
async function resolveHallway(side: Side, view: Request['view'], fit: FittedTransformation, signal: AbortSignal) {
  const { ends, entrance } = side
  if (!ends || !entrance || side.leg) return true
  let leg: Trip
  try {
    leg = await view.directions(...ends, 'walk', signal)
  } catch (error) {
    signal.throwIfAborted()
    // A closed corridor rules out one entrance. A failed check cannot verify any of them.
    if (error instanceof AccessCheckError) throw error
    return false
  }
  signal.throwIfAborted()
  if (!leg.line?.length) return false
  const line = leg.line.map(([x, z]) => fit.forward(pixel(x, z)))
  const tip = ends[0] === entrance.door.key ? line[0] : line.at(-1)!
  if (!(groundDistance(tip, entrance.hallTip) < 0.1)) return false
  side.line = line
  side.leg = leg
  return true
}

// A floor's own cutaway hides the deck and the walks to the doors above it.
const heights = new WeakMap<Walking, ReadonlyMap<string, number>>()
function highest(network: Walking, edges: readonly string[]): Storey | undefined {
  let levels = heights.get(network)
  if (!levels) heights.set(network, (levels = outdoorLevels(network)))
  const level = Math.max(...edges.map((id) => levels.get(id) ?? 0))
  return level > 0 ? (String(level) as Floor) : undefined
}

/** The visitor counts a lift or stair in a trip's length but not in the step's own metres. Give each climb
 * its share of the difference, so that the steps add up to the trip. */
function withClimbs<S extends { message: string; metres?: number }>(steps: readonly S[], total: number): S[] {
  const rest = total - steps.reduce((sum, s) => sum + (s.metres ?? 0), 0)
  const shares = steps.map(({ message, metres }) => {
    if (!message.startsWith('Take ')) return 0
    const rise = Number(/ (?:up|down) ([\d.]+) m\b/.exec(message)?.[1] ?? 0)
    return metres === undefined ? 1 : Math.hypot(metres, rise) - metres
  })
  const sum = shares.reduce((a, b) => a + b, 0)
  // An older visitor gives no lengths at all. Leave those out rather than put the whole walk in the lift.
  if (!(rest > 0) || !sum || steps.some((s, i) => s.metres === undefined && !shares[i])) return [...steps]
  return steps.map((s, i) => (shares[i] ? { ...s, metres: (s.metres ?? 0) + (rest * shares[i]) / sum } : s))
}

type Walk = NonNullable<ReturnType<Walking['walkBetween']>>
type ThroughBuilding = { entry: Side; exit: Side; after: Walk }
function entranceLevel(side: Side): Storey | undefined {
  return side.approach ? (side.lab ? '11-1' : '14-2') : side.entrance?.floor
}

function combine(network: Walking, a: Side, b: Side, walk: Walk, overlap: boolean, via?: ThroughBuilding): Journey {
  const { nameOf } = network
  const steps: Step[] = []
  const warnings = new Set<string>()
  // Follow the reviewed thresholds in the direction of travel.
  const approaches: OutdoorLine[] = []
  const drawnWalks: OutdoorLine[] = []
  const doors: Overview['doors'] = []
  const sections: Overview['sections'] = {}
  const indoor: XY[][] = []
  // The ends of this sequence also anchor the A and B pins. Assemble
  // the extent in walking order, including the stairs before an exit.
  const extent: XY[] = []
  function indoorLine(line: XY[]) {
    if (line.length > 1) indoor.push(line)
    extent.push(...line)
  }
  function stairs(entrance: Entrance, exit: boolean) {
    if (!entrance.transfer.length) return
    indoorLine(exit ? [...entrance.stairLine].reverse() : entrance.stairLine)
    const parts = exit ? [...entrance.transfer].reverse() : entrance.transfer
    for (const { line, metres, up, down } of parts) {
      steps.push({
        floor: line.storey as Floor,
        lower: exit ? { ...line, points: [...line.points].reverse() } : line,
        metres,
        message: (exit ? up : down) + ' · ' + distanceText(metres),
      })
    }
  }
  function addIndoor(side: Side) {
    const { leg, ends } = side
    if (!leg) return
    indoorLine(side.line)
    const asked: IndoorLeg | undefined = ends && { from: ends[0], to: ends[1], profile: 'walk', trip: leg }
    for (const warning of leg.warnings) warnings.add(warning)
    withClimbs(leg.steps, leg.metres).forEach((s, index) =>
      steps.push({ ...s, indoor: asked && { leg: asked, index }, visit: (guide) => leg.show(index, guide) }),
    )
  }
  function link(side: Side, exit: boolean) {
    if (side.approach) {
      const approach = { points: side.approach, levels: [entranceLevel(side)!] }
      approaches.push(approach)
      extent.push(...side.approach)
      sections[steps.length] = approach
      if (side.lab) {
        steps.push({
          message:
            (exit ? 'From the lab lobby to L16' : 'From L16 to the lab lobby · Permission required') +
            ' · ' +
            distanceText(side.gap),
          metres: side.gap,
        })
        return
      }
      steps.push({
        message:
          (exit ? 'Leave the Sport Centre at 14-200' : 'Go to the Sport Centre entrance 14-200') +
          ' · ' +
          distanceText(side.gap),
        metres: side.gap,
      })
      return
    }
    if (!side.entrance) return
    const { door, room, building, floor, approach, transfer } = side.entrance
    const { gap, line } = side
    if (exit) stairs(side.entrance, true)
    const index = steps.length + (line.length === 1 && !transfer.length ? 0 : exit ? -1 : 1)
    const coordinate = transfer.length ? side.entrance.tip : exit ? line.at(-1)! : line[0]
    doors.push({ name: side.entrance.indoorRoom ? room : door.name, coordinate, index, storey: floor })
    const path = [coordinate, ...approach.slice(1)]
    const threshold = entranceThreshold(side.entrance)
    approaches.push({
      points: exit ? path : path.reverse(),
      levels: [floor],
      passage: threshold && { threshold, exit },
    })
    extent.push(...path)
    if (side.entrance.via) warnings.add(room + ' · ' + side.entrance.review)
    sections[steps.length] = approaches.at(-1)!
    if (side.entrance.levelAgrees === false)
      warnings.add(
        `The ground outside ${room} is about ${Math.abs(side.entrance.aboveFloor!).toFixed(1)} m ${side.entrance.aboveFloor! > 0 ? 'above' : 'below'} ${storeyName(floor)}. Expect stairs, or a door on another floor.`,
      )
    const direction = exit ? 'Exit' : 'Enter'
    steps.push({
      crossing: { direction, room, floor, building, threshold },
      message: `${direction} ${building} via ${room} · ${storeyName(floor)} · ${distanceText(gap)}`,
      metres: gap,
    })
    if (!exit) stairs(side.entrance, false)
  }
  addIndoor(a)
  link(a, true)
  function outside(walk: Walk, from: Side, to: Side) {
    // Each exterior walk serves the entrances at its ends. A through
    // building trip has two independent walks, potentially on different floors.
    const reached = [entranceLevel(from), entranceLevel(to)].filter((s): s is Storey => s !== undefined)
    const line = (points: XY[], edges: readonly string[]): OutdoorLine => {
      const opens = highest(network, edges)
      // Between two trail points no door hides the line, so it stays on every floor.
      return {
        points,
        levels: opens && reached.length ? [...new Set([...reached, opens])] : reached,
        ...(opens && { opens }),
      }
    }
    drawnWalks.push(
      line(
        walk.drawn,
        walk.steps.flatMap((s) => s.edges),
      ),
    )
    extent.push(...walk.drawn)
    for (const warning of walk.warnings) warnings.add(warning)
    for (const s of walk.steps) {
      sections[steps.length] = line(s.coordinates, s.edges)
      steps.push({
        message: 'Follow ' + nameOf(s.id) + ' · ' + distanceText(s.metres),
        metres: s.metres,
      })
    }
    if (walk.missing) warnings.add('Building 4 includes a 35.7 m gap in the trace.')
    if (walk.floorSensitive) warnings.add('The Building 8 bus loop path has an unresolved Floor 2 transition.')
  }
  outside(walk, a, via?.entry ?? b)
  if (via) {
    link(via.entry, false)
    addIndoor(via.exit)
    link(via.exit, true)
    outside(via.after, via.exit, b)
  }
  link(b, false)
  addIndoor(b)
  if (!walk.metres && !doors.length && !approaches.length) warnings.add('Both stops are at the same point.')
  if (overlap) warnings.add('The bus loop trace overlaps the building. Its indoor portion is unresolved.')
  const indoorMetres = [a, b, via?.entry, via?.exit].reduce(
    (sum, side) => sum + (side?.leg?.metres ?? 0) + (side?.entrance?.stairMetres ?? 0),
    0,
  )
  const outsideMetres =
    walk.metres + (via?.after.metres ?? 0) + a.gap + b.gap + (via ? via.entry.gap + via.exit.gap : 0)
  return {
    metres: indoorMetres + outsideMetres,
    steps,
    warnings: [...warnings],
    overview: {
      indoor,
      walks: via ? [walk.coordinates, via.after.coordinates] : [walk.coordinates],
      drawnWalks,
      approaches,
      doors,
      sections,
      extent,
      indoorMetres,
      outsideMetres,
    },
    show(index, guide) {
      const step = index === undefined ? undefined : steps[index]
      if (step?.visit) step.visit(guide)
      else if (index === undefined) (a.leg ?? via?.exit.leg ?? b.leg)?.show()
    },
  }
}

// The lab walk still has no continuous outdoor path to the main loop.
// For disconnected outdoor stops require a real visitor itinerary between two
// permitted approaches. Keep the outdoor lines separate in the overview.
const exposureCost = (request: Request, metres: number) => (request.shelter ? 2 : 1) * metres

async function throughBuilding(req: Request, a: Side, b: Side, fit: FittedTransformation, signal: AbortSignal) {
  const { network } = req.campus
  const entrances = reviewEntrances(req.campus, fit).filter(
    (e) => !e.localKeys && e.gap <= maxEntranceGap && !req.excludedEntrances?.has(e.room) && extraOf(req, e) < Infinity,
  )
  const links = (stop: Stop, arrival: boolean) =>
    entrances.flatMap((entrance) => {
      const from = arrival ? entrance.stop : stop
      const to = arrival ? stop : entrance.stop
      const clear = network.walkBetween(from, to, true)
      const walk = clear ?? network.walkBetween(from, to)
      return walk ? [{ entrance, walk, overlap: !clear }] : []
    })
  const exits = links(b.stop, true)
  const pairs = links(a.stop, false).flatMap((first) =>
    exits.map((last) => {
      const entry = first.entrance,
        exit = last.entrance
      const minimum =
        exposureCost(req, first.walk.metres + last.walk.metres + a.gap + b.gap + entry.gap + exit.gap) +
        entry.stairMetres +
        exit.stairMetres +
        leastHallway(req, entry.door, exit.door, exit.room) +
        extraOf(req, entry) +
        extraOf(req, exit)
      return { entry, exit, before: first.walk, after: last.walk, minimum, overlap: first.overlap || last.overlap }
    }),
  )
  pairs.sort((x, y) => Number(x.overlap) - Number(y.overlap) || x.minimum - y.minimum)
  let best: { route: Journey; overlap: boolean; metres: number } | undefined
  for (const { entry, exit, before, after, minimum, overlap } of pairs) {
    if (best && (overlap !== best.overlap || minimum >= best.metres)) break
    const inside: Side = {
      entrance: exit,
      stop: exit.stop,
      gap: exit.gap,
      ends: [entry.door.key, exit.door.key],
      line: [],
    }
    if (!(await resolveHallway(inside, req.view, fit, signal)) || groundDistance(inside.line[0], entry.hallTip) >= 0.1)
      continue
    const route = combine(network, a, b, before, overlap, {
      entry: { stop: entry.stop, line: inside.line, gap: entry.gap, entrance: entry },
      exit: inside,
      after,
    })
    const outside = route.overview!.outsideMetres
    const metres =
      route.metres +
      (exposureCost(req, outside) - outside) +
      (inside.leg?.extra ?? 0) +
      extraOf(req, entry) +
      extraOf(req, exit)
    if (!best || metres < best.metres) best = { route, overlap, metres }
  }
  return best?.route
}

/** Both apps name their switch this way. */
export const OUTDOORS_OPEN =
  'There is a walk outside: turn on Route via outdoors. Its stairs and slopes are not checked for step-free access.'

async function campusBase(req: Request, signal: AbortSignal): Promise<Journey> {
  const { from, to, profile, outside, campus, view } = req
  if (indoors(from) && indoors(to) && !outside) {
    const trip = await view.directions(from.key, to.key, profile, signal).catch(async (error: unknown) => {
      signal.throwIfAborted()
      if (error instanceof AccessCheckError) throw error
      // A section with a door of its own meets the rest of campus only outside. Say so once such a walk is
      // really found, and only to someone who has not asked to avoid steps: nothing outdoors is checked for
      // those. Any other refused room has no door to try, so it is refused at once.
      const open =
        profile === 'walk' &&
        from.key !== to.key &&
        entranceCandidates(campus.network).some((e) => [from.key, to.key].some((key) => e.localKeys?.includes(key))) &&
        (await campusBase({ ...req, outside: true }, signal).then(
          () => true,
          () => false,
        ))
      signal.throwIfAborted()
      if (!open || !(error instanceof Error)) throw error
      throw Error(error.message + ' ' + OUTDOORS_OPEN)
    })
    const leg: IndoorLeg = { from: from.key, to: to.key, profile, trip }
    return {
      ...trip,
      steps: withClimbs(trip.steps, trip.metres).map((s, index) => ({ ...s, indoor: { leg, index } })),
    }
  }
  if (profile !== 'walk')
    throw Error('Outdoor grades and barriers are unverified. Choose Walking to preview this trip.')
  if (campus.outlineHash !== shellHash) throw Error('The visitor drawing changed. Recheck its alignment first.')
  if (!indoors(from) && !indoors(to) && from.id === sportRoom && to.id === sportRoom)
    throw Error('Choose a different starting point or destination.')
  const { walkBetween } = campus.network
  const fit = fitCampus(initialDraft().draft?.project ?? original)
  const entrances = indoors(from) || indoors(to) ? reviewEntrances(campus, fit) : []
  if (entrances.length && entrances.every((e) => req.excludedEntrances?.has(e.room)))
    throw Error('All entrances are excluded. Review entrances to allow one.')
  const starts = sides(req, true, entrances)
  const ends = sides(req, false, entrances)
  // A worker is created per hallway request. Rank unresolved legs at their
  // minimum possible distance and retry whenever the winner changes or fails.
  const approach = (side: Side) => ({
    stop: side,
    entrance: side.entrance?.door.key,
    metres:
      exposureCost(req, side.gap) +
      (side.entrance?.stairMetres ?? 0) +
      (side.leg ? side.leg.metres + (side.leg.extra ?? 0) : (side.minimum ?? 0)) +
      extraOf(req, side.entrance),
  })
  const walks = new Map<Stop, Map<Stop, ReturnType<typeof connect>>>()
  function connect(a: Side, b: Side, throughDoor: boolean) {
    const exterior = throughDoor ? walkBetween(a.stop, b.stop, true) : undefined
    const walk = exterior ?? walkBetween(a.stop, b.stop)
    if (!walk) return null
    const overlap = exterior === null
    return {
      walk: { route: walk, overlap },
      metres: exposureCost(req, walk.metres) + walk.extra,
      priority: Number(walk.missing) * 2 + Number(overlap),
    }
  }
  function select() {
    return campus.selectIndoorJourney(starts.map(approach), ends.map(approach), (a, b, throughDoor) => {
      let row = walks.get(a.stop)
      if (!row) walks.set(a.stop, (row = new Map()))
      if (!row.has(b.stop)) row.set(b.stop, connect(a, b, throughDoor))
      return row.get(b.stop)!
    })
  }
  let best = select()
  while (best) {
    const a = best.start.stop
    const b = best.end.stop
    if ((!a.ends || a.leg) && (!b.ends || b.leg)) break
    const [okA, okB] = await Promise.all([resolveHallway(a, view, fit, signal), resolveHallway(b, view, fit, signal)])
    if (!okA) starts.splice(starts.indexOf(a), 1)
    if (!okB) ends.splice(ends.indexOf(b), 1)
    best = select()
  }
  if (!best && starts.length === 1 && ends.length === 1) {
    // L16 needs an indoor transfer even when the far end is a separate
    // local hallway. Verify that final leg with the visitor as well.
    const a = starts[0]
    const b = ends[0]
    if (
      campus.network.component(a.stop) !== campus.network.component(b.stop) &&
      (await resolveHallway(a, view, fit, signal)) &&
      (await resolveHallway(b, view, fit, signal))
    ) {
      const via = await throughBuilding(req, a, b, fit, signal)
      if (via) return via
    }
  }
  if (!best)
    throw Error(
      'No supported indoor approach connects these stops to the trails. Check the placement or choose another route.',
    )
  return combine(campus.network, best.start.stop, best.end.stop, best.walk.route, best.walk.overlap)
}

// Facility drawings have independent local coordinates. Stitch at a single
// entrance, leaving all campus entrance exclusions and trail routing intact.
export function sameFacility(from?: Destination, to?: Destination) {
  const code = (p?: Destination) =>
    isFacility(p) ? p.facility : p && !indoors(p) && p.id === sportRoom ? '14' : undefined
  return (isFacility(from) || isFacility(to)) && code(from) === code(to) ? code(from) : undefined
}
/** A trip within one facility never needs to leave it, even with a campus link's outdoor preference. */
export function usesOutdoorPaths(from: Destination, to: Destination, via = false) {
  return !sameFacility(from, to) && (via || !indoors(from) || !indoors(to))
}
function facilityLeg(...trip: Parameters<typeof facilityJourney>) {
  const leg = facilityJourney(...trip)
  return { ...leg, steps: withClimbs(leg.steps, leg.metres) }
}
/** The trip, with its notes sorted into those for the person walking and those for whoever keeps the map. */
export async function campusJourney(req: Request, signal: AbortSignal): Promise<Journey> {
  const journey = await wholeJourney(req, signal)
  return { ...journey, ...sortNotes(journey.warnings) }
}

async function wholeJourney(req: Request, signal: AbortSignal): Promise<Journey> {
  signal.throwIfAborted()
  const { from, to, profile, lift = false } = req
  if (lowerHall(from) || lowerHall(to))
    return lowerJourney(req, signal, wholeJourney, () => fitCampus(initialDraft().draft?.project ?? original).forward)
  const local = sameFacility(from, to)
  if (local && !indoors(from) && !indoors(to)) {
    if ((from.id === sportRoom || to.id === sportRoom) && req.excludedEntrances?.has(sportRoom))
      throw Error('The Sport Centre entrance is excluded.')
    return { ...facilityLeg(local, from.id, to.id, profile, lift, req.limits?.out), show: () => {} }
  }
  const base = await campusBase(req, signal)
  if (!isFacility(from) && !isFacility(to)) return base
  const leg = (stop: FacilityStop, exit: boolean) => {
    const door = entranceKey(stop.facility)
    return facilityLeg(stop.facility, exit ? stop.id : door, exit ? door : stop.id, profile, lift, req.limits?.out)
  }
  const first = isFacility(from) ? leg(from, true) : undefined
  const last = isFacility(to) ? leg(to, false) : undefined
  const steps = [...(first?.steps ?? []), ...base.steps, ...(last?.steps ?? [])]
  const shift = first?.steps.length ?? 0
  const metres = (first?.metres ?? 0) + (last?.metres ?? 0)
  const map = base.overview!
  const doors = map.doors.map((d) => ({ ...d, index: d.index + shift }))
  function addDoor(p: FacilityStop, index: number) {
    const lab = p.facility === '11'
    doors.push({
      name: lab ? '11-121' : sportRoom,
      coordinate: lab ? labDoor : sportStop.coordinate,
      index,
      storey: lab ? '11-1' : '14-2',
    })
  }
  if (isFacility(from)) addDoor(from, shift - 1)
  if (isFacility(to)) addDoor(to, shift + base.steps.length)
  return {
    steps,
    metres: base.metres + metres,
    warnings: [...new Set([...(first?.warnings ?? []), ...(last?.warnings ?? []), ...base.warnings])],
    overview: {
      ...map,
      doors,
      indoorMetres: map.indoorMetres + metres,
      sections: Object.fromEntries(Object.entries(map.sections).map(([k, v]) => [Number(k) + shift, v])),
    },
    show(index, guide) {
      if (index === undefined) base.show()
      else if (index >= shift && index < shift + base.steps.length) base.show(index - shift, guide)
    },
  }
}
