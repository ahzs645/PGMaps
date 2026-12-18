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
import { reviewEntrances, maxEntranceGap, type Entrance } from './entrances'
import { fitCampus, original, pixel, shellHash } from './alignment'
import { draftKey, readLocalDraft } from '../dev-georeference/drafts'
import { groundDistance, type FittedTransformation } from '../dev-georeference/transforms'
import { distanceText, type Walking, type XY, type Stop } from './walking'
import type { Campus, Floor, Place, Profile, Trip, Visitor } from './campus'

export type CampusMapData = Campus & { network: Walking }
export type Destination = Place | Stop
export const indoors = (item?: Destination): item is Place => !!item && 'key' in item
export function searchCampus(campus: CampusMapData, query: string): Destination[] {
  const { choices, anchor, nameOf } = campus.network
  const q = query.trim().toLowerCase()
  const matches = choices
    .filter(
      (id) =>
        id.toLowerCase() === q ||
        nameOf(id).toLowerCase().includes(q) ||
        campus.network.walks.paths[id]?.originalName.toLowerCase().includes(q),
    )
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
        return text.includes(q) ? [facilityPlace(campus.network, item.id)!] : []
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
  leg?: Trip
  ends?: [from: string, to: string]
  line: XY[]
  gap: number
  entrance?: Entrance
}
export type Overview = {
  indoor: XY[][]
  walks: XY[][]
  links: XY[][]
  doors: { name: string; coordinate: XY; index: number }[]
  sections: Record<number, XY[]>
  extent: XY[]
  indoorMetres: number
  outsideMetres: number
  gapMetres: number
}
type Step = {
  facility?: FacilitySection
  message: string
  crossing?: { direction: 'Enter' | 'Exit'; room: string; floor: Floor; building: string }
  floor?: Floor
  /** Which indoor leg, and which of its steps, this is. */
  indoor?: { leg: IndoorLeg; index: number }
  visit?: () => void
}
export type Journey = {
  metres: number
  steps: Step[]
  warnings: string[]
  overview?: Overview
  show: (index?: number) => void
}
export type Request = {
  view: Visitor
  campus: CampusMapData
  from: Destination
  to: Destination
  profile: Profile
  lift?: boolean
  outside: boolean
  excludedEntrances?: ReadonlySet<string>
}

async function sides(
  req: Request,
  start: boolean,
  fit: FittedTransformation,
  signal: AbortSignal,
  entrances: Entrance[],
): Promise<Side[]> {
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
  for (const entrance of entrances) {
    signal.throwIfAborted()
    const { room, door, stop, gap } = entrance
    if (req.excludedEntrances?.has(room) || !(gap <= maxEntranceGap)) continue
    const ends: Side['ends'] = start ? [place.key, door.key] : [door.key, place.key]
    let leg: Trip
    try {
      leg = await req.view.directions(...ends, 'walk', signal)
    } catch {
      signal.throwIfAborted()
      continue
    }
    if (!leg.line?.length) continue
    const line = leg.line.map(([x, z]) => fit.forward(pixel(x, z)))
    const tip = start ? line.at(-1)! : line[0]
    // Refuse a changed hallway endpoint even when it happens to be near a trail.
    if (groundDistance(tip, entrance.tip) < 0.1) results.push({ leg, ends, entrance, line, stop, gap })
  }
  return results
}

type Walk = NonNullable<ReturnType<Walking['walkBetween']>>
type ThroughBuilding = { entry: Side; exit: Side; after: Walk }
function combine(
  { nameOf, decisions }: Walking,
  a: Side,
  b: Side,
  walk: Walk,
  overlap: boolean,
  via?: ThroughBuilding,
): Journey {
  const steps: Step[] = []
  const warnings = new Set<string>()
  const links: XY[][] = []
  const doors: Overview['doors'] = []
  const sections: Overview['sections'] = {}
  function addIndoor(side: Side) {
    const { leg, ends } = side
    if (!leg) return
    const asked: IndoorLeg | undefined = ends && { from: ends[0], to: ends[1], profile: 'walk', trip: leg }
    for (const warning of leg.warnings) warnings.add(warning)
    leg.steps.forEach((s, index) =>
      steps.push({ ...s, indoor: asked && { leg: asked, index }, visit: () => leg.show(index) }),
    )
  }
  function link(side: Side, exit: boolean) {
    if (side.approach) {
      links.push(side.approach)
      sections[steps.length] = side.approach
      if (side.lab) {
        steps.push({
          message:
            (exit ? 'From the lab lobby to L16' : 'From L16 to the lab lobby · Permission required') +
            ' · ' +
            distanceText(side.gap) +
            ' estimated',
        })
        warnings.add('The L16 connection to the lab door is unverified.')
        return
      }
      steps.push({
        message:
          (exit ? 'From the Sport Centre entrance 14-200 to L02' : 'From L02 to the Sport Centre entrance 14-200') +
          ' · ' +
          distanceText(side.gap) +
          ' estimated',
      })
      warnings.add('The Sport Centre approach to the west door is unverified.')
      return
    }
    if (!side.entrance) return
    const { door, room, building, floor, trail } = side.entrance
    const { gap, line, stop } = side
    doors.push({ name: door.name, coordinate: exit ? line.at(-1)! : line[0], index: steps.length + (exit ? -1 : 1) })
    links.push(exit ? [line.at(-1)!, stop.coordinate] : [stop.coordinate, line[0]])
    sections[steps.length] = links.at(-1)!
    if (side.entrance.footprint === 'inside')
      warnings.add(
        'The ' + trail + ' trail point is ' + side.entrance.location + '. Check the approach at ' + room + '.',
      )
    if (side.entrance.levelAgrees === false)
      warnings.add(
        `The ground outside ${room} is about ${Math.abs(side.entrance.aboveFloor!).toFixed(1)} m ${side.entrance.aboveFloor! > 0 ? 'above' : 'below'} Floor ${floor}. Expect stairs, or a door on another floor.`,
      )
    const direction = exit ? 'Exit' : 'Enter'
    steps.push({
      crossing: { direction, room, floor, building },
      message: `Provisional ${exit ? 'exit' : 'entry'} · ${direction} ${building} via ${room} · Floor ${floor} · ${trail} · ${distanceText(gap)} gap`,
    })
  }
  addIndoor(a)
  link(a, true)
  function outside(walk: Walk) {
    for (const s of walk.steps) {
      const contact = decisions.get(s.id)
      sections[steps.length] = s.coordinates
      if (contact) links.push(s.coordinates)
      steps.push({
        message: (contact ? 'Assumed link ' + s.id : 'Follow ' + nameOf(s.id)) + ' · ' + distanceText(s.metres),
      })
    }
    if (walk.missing) warnings.add('Building 4 includes a 35.7 m gap in the trace.')
    if (walk.floorSensitive) warnings.add('The Building 8 bus loop path has an unresolved Floor 2 transition.')
    if (walk.contacts.length)
      warnings.add('Assumed trail connections · ' + walk.contacts.map((c) => c.id).join(', ') + '.')
  }
  outside(walk)
  if (via) {
    link(via.entry, false)
    addIndoor(via.exit)
    link(via.exit, true)
    outside(via.after)
  }
  link(b, false)
  addIndoor(b)
  if (!walk.metres && !doors.length && !links.length) warnings.add('Both stops are at the same point.')
  if (overlap) warnings.add('The bus loop trace overlaps the building. Its indoor portion is unresolved.')
  if (doors.length) warnings.add('Dashed entrance links are estimated. Door access and level changes are unconfirmed.')
  const indoorMetres = (a.leg?.metres ?? 0) + (b.leg?.metres ?? 0) + (via?.exit.leg?.metres ?? 0)
  const outsideMetres = walk.metres + (via?.after.metres ?? 0)
  const gapMetres = a.gap + b.gap + (via ? via.entry.gap + via.exit.gap : 0)
  return {
    metres: indoorMetres + outsideMetres + gapMetres,
    steps,
    warnings: [...warnings],
    overview: {
      indoor: [a.line, via?.exit.line ?? [], b.line].filter((line) => line.length > 1),
      walks: via ? [walk.coordinates, via.after.coordinates] : [walk.coordinates],
      links,
      doors,
      sections,
      extent: [
        ...(a.approach ?? a.line),
        ...walk.coordinates,
        ...(via ? [...via.exit.line, ...via.after.coordinates] : []),
        ...(b.approach ?? b.line),
      ],
      indoorMetres,
      outsideMetres,
      gapMetres,
    },
    show(index) {
      const step = index === undefined ? undefined : steps[index]
      if (step?.visit) step.visit()
      else if (index === undefined) (a.leg ?? via?.exit.leg ?? b.leg)?.show()
    },
  }
}

// The EFL and main paths end on opposite sides of the Research Laboratory.
// For disconnected outdoor stops require a real visitor itinerary between two
// permitted approaches. Keep the outdoor lines separate in the overview.
async function throughBuilding(req: Request, a: Side, b: Side, fit: FittedTransformation, signal: AbortSignal) {
  const { network } = req.campus
  const entrances = reviewEntrances(req.campus, fit).filter(
    (e) => e.gap <= maxEntranceGap && !req.excludedEntrances?.has(e.room),
  )
  let best: { route: Journey; overlap: boolean } | undefined
  for (const entry of entrances) {
    const first = network.walkBetween(a.stop, entry.stop, true)
    const before = first ?? network.walkBetween(a.stop, entry.stop)
    if (!before) continue
    for (const exit of entrances) {
      const last = network.walkBetween(exit.stop, b.stop, true)
      const after = last ?? network.walkBetween(exit.stop, b.stop)
      if (!after || entry.room === exit.room) continue
      const overlap = !first || !last
      if (overlap && best && !best.overlap) continue
      const [inside] = await sides({ ...req, from: entry.door }, true, fit, signal, [exit])
      if (!inside || groundDistance(inside.line[0], entry.tip) >= 0.1) continue
      const route = combine(network, a, b, before, overlap, {
        entry: { stop: entry.stop, line: inside.line, gap: entry.gap, entrance: entry },
        exit: inside,
        after,
      })
      if (!best || best.overlap !== overlap || route.metres < best.route.metres) best = { route, overlap }
    }
  }
  return best?.route
}

async function campusBase(req: Request, signal: AbortSignal): Promise<Journey> {
  const { from, to, profile, outside, campus, view } = req
  if (indoors(from) && indoors(to) && !outside) {
    const trip = await view.directions(from.key, to.key, profile, signal)
    const leg: IndoorLeg = { from: from.key, to: to.key, profile, trip }
    return { ...trip, steps: trip.steps.map((s, index) => ({ ...s, indoor: { leg, index } })) }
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
    throw Error('All proposed entrances are excluded. Review entrances to allow a preview crossing.')
  const [starts, ends] = await Promise.all([
    sides(req, true, fit, signal, entrances),
    sides(req, false, fit, signal, entrances),
  ])
  signal.throwIfAborted()
  // The toolkit ranks complete trips. UNBC supplies its placement, candidate
  // transfers and preference to avoid the known gap and building overlap.
  const approach = (side: Side) => ({
    stop: side,
    entrance: side.entrance?.door.key,
    metres: side.gap + (side.leg?.metres ?? 0),
  })
  const best = campus.selectIndoorJourney(starts.map(approach), ends.map(approach), (a, b, throughDoor) => {
    const exterior = throughDoor ? walkBetween(a.stop, b.stop, true) : undefined
    const walk = exterior ?? walkBetween(a.stop, b.stop)
    if (!walk) return null
    const overlap = exterior === null
    return { walk: { route: walk, overlap }, metres: walk.metres, priority: Number(walk.missing) * 2 + Number(overlap) }
  })
  if (!best && !indoors(from) && !indoors(to)) {
    const via = await throughBuilding(req, starts[0], ends[0], fit, signal)
    if (via) return via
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
export async function campusJourney(req: Request, signal: AbortSignal): Promise<Journey> {
  signal.throwIfAborted()
  const { from, to, profile, lift = false } = req
  const local = sameFacility(from, to)
  if (local && !indoors(from) && !indoors(to)) {
    if ((from.id === sportRoom || to.id === sportRoom) && req.excludedEntrances?.has(sportRoom))
      throw Error('The Sport Centre entrance is excluded.')
    return { ...facilityJourney(local, from.id, to.id, profile, lift), show: () => {} }
  }
  const base = await campusBase(req, signal)
  if (!isFacility(from) && !isFacility(to)) return base
  const leg = (stop: FacilityStop, exit: boolean) => {
    const door = entranceKey(stop.facility)
    return facilityJourney(stop.facility, exit ? stop.id : door, exit ? door : stop.id, profile, lift)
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
    doors.push({ name: lab ? '11-121' : sportRoom, coordinate: lab ? labDoor : sportStop.coordinate, index })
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
    show(index) {
      if (index === undefined) base.show()
      else if (index >= shift && index < shift + base.steps.length) base.show(index - shift)
    },
  }
}
