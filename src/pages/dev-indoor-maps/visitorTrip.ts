import { estimateWalk, guideAtPace } from '../../lib/routeTools/indoorTiming'
import { alongWalk, type VisitStop } from './alongWalk'
import { indoors, type Overview } from './campusJourney'
import { gradeLabel, joinProfiles, walkProfile, type GroundHeight, type WalkProfile } from './campusGround'
import { outagesAt } from './campusRules'
import { otherWay, planTrip, type PlannedTrip, type TripRequest } from './planTrip'
import { remainingWalk } from './routeHelp'
import { tripGuide } from './tripGuide'
import { distanceText } from './walking'

export type RouteChoice = {
  /** Facts about the active walk, shown beside a single eligible alternative. */
  current: { label: string; outside: string; via: string }
  shelter: boolean
  label: string
  detail: string
  via: string
  metres: number
  outside: number
  minutes: number
  slower: { minutes: number; detail: string }
  doors: string[]
}
export type VisitRequest = TripRequest & { stop?: string }
export type VisitorTrip = PlannedTrip & {
  alternative?: RouteChoice & Pick<Overview, 'walks'>
  detour?: string
  stop?: VisitStop
  departure?: number
}

/** A preview is computed separately and cannot advance the current instruction. */
export function describeWalk(trip: VisitorTrip, slower = false) {
  const duration = guideAtPace(tripGuide(trip.steps, trip.floors), slower)[0]?.left.time ?? '0 s'
  const messages = [...trip.notices.map((notice) => notice.text), ...trip.warnings]
  if (trip.detour) messages.push(trip.detour)
  return { summary: remainingWalk(trip.metres, trip.steps.length, duration), warnings: [...new Set(messages)] }
}

/** Grades cover only the outdoor paths measured by the ground grid, never the door sill. */
function steepestPath(profile?: WalkProfile) {
  const value = profile?.steepest?.grade
  return value == null ? undefined : 'Est. max grade ' + gradeLabel(value)
}
export function comparisonRow(
  option: VisitorTrip['alternative'],
  ground?: GroundHeight,
  currentSlope?: WalkProfile,
): RouteChoice | undefined {
  if (!option) return
  const { walks, ...row } = option
  const slope =
    ground && walks?.length
      ? joinProfiles(walks.filter((w) => w.length > 1).map((w) => walkProfile(w, ground)))
      : undefined
  const withGrade = (via: string, profile?: WalkProfile) => [via, steepestPath(profile)].filter(Boolean).join(' · ')
  return {
    ...row,
    current: { ...row.current, via: withGrade(row.current.via, currentSlope) },
    via: withGrade(row.via, slope),
  }
}

function routeVia(guide: ReturnType<typeof tripGuide>) {
  const doors = guide.flatMap((step) => (step.door ? [step.door] : []))
  const changes = new Set(guide.flatMap((step) => (step.to ? [step.lift ?? step.move] : [])))
  const via = [doors.length ? 'Door ' + doors.join(' and ') : '', ...changes].filter(Boolean).join(' · ')
  return { doors, via }
}

function choice(trip: PlannedTrip, other: PlannedTrip, shelter: boolean): NonNullable<VisitorTrip['alternative']> {
  const outside = other.overview!.outsideMetres
  const change = trip.overview!.outsideMetres - outside
  const diff = other.metres - trip.metres
  const guide = tripGuide(other.steps, other.floors)
  const minutes = guide[0].left.minutes
  const detail = (time: string) =>
    [distanceText(other.metres) + ' total', time, distanceText(outside) + ' outside'].join(' · ')
  const slower = estimateWalk(guide[0].left.metres, guide[0].left.transfer, true)
  return {
    current: {
      label: shelter ? 'Standard route' : 'Less outside',
      outside: distanceText(trip.overview!.outsideMetres) + ' outside',
      via: routeVia(tripGuide(trip.steps, trip.floors)).via,
    },
    shelter,
    walks: other.overview!.walks,
    metres: other.metres,
    outside,
    minutes,
    ...routeVia(guide),
    label: shelter
      ? Math.round(change) + ' m less outside'
      : diff < -1
        ? Math.round(-diff) + ' m shorter'
        : 'Use standard route',
    detail: detail(guide[0].left.time),
    slower: { minutes: slower.minutes, detail: detail(slower.time) },
  }
}

/** Explanations compare with the usual way internally. Never offer an unchecked reference trip as a choice. */
async function detour(request: TripRequest, trip: PlannedTrip, signal: AbortSignal) {
  const { rules, at = new Date() } = request
  if (!rules || !(rules.doors.length || outagesAt(rules, at).length || rules.areas.some((area) => !area.fence))) return
  const { longer, because } = await otherWay(request, trip, signal)
  if (!because.length) return
  const reasons = because.map(({ text }) => text)
  if (longer && longer >= 1) reasons.push('This adds ' + distanceText(longer) + ' to the usual route.')
  return reasons.join(' ')
}

/** Shared visitor planner. Freeze the departure time and all access rules for both runs. */
export async function visitorTrip(input: VisitRequest, signal: AbortSignal): Promise<VisitorTrip> {
  const request = { ...input, at: input.at ?? new Date() }
  if (
    !request.worker &&
    request.rules &&
    outagesAt(request.rules, request.at).length &&
    (indoors(request.from) || indoors(request.to))
  ) {
    throw Error('Cannot check the lift and stair restrictions. Try again before setting out.')
  }
  const standard = await planTrip({ ...request, shelter: false }, signal)
  signal.throwIfAborted()
  const departure = request.at.getTime()
  if (request.stop) return { ...(await alongWalk(request, standard, request.stop, signal)), departure }
  let trip = standard
  let alternative: VisitorTrip['alternative']
  if (
    request.worker &&
    request.profile === 'walk' &&
    !standard.notices.some((notice) => notice.tone === 'warning') &&
    standard.overview?.doors.length &&
    standard.overview.outsideMetres > 1 &&
    (indoors(request.from) || indoors(request.to))
  ) {
    const less = await planTrip({ ...request, shelter: true }, signal).catch(() => undefined)
    signal.throwIfAborted()
    // Requiring a measurable saving keeps almost identical walks out of the chooser.
    if (
      less?.overview &&
      !less.notices.some((notice) => notice.tone === 'warning') &&
      less.overview.outsideMetres + 1 <= standard.overview.outsideMetres
    ) {
      trip = request.shelter ? less : standard
      alternative = choice(trip, request.shelter ? standard : less, !request.shelter)
    }
  }
  const reason = await detour({ ...request, shelter: trip !== standard }, trip, signal).catch(() => undefined)
  signal.throwIfAborted()
  return { ...trip, alternative, detour: reason, departure }
}
